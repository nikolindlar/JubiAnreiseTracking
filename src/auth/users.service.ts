import { Injectable } from "@nestjs/common";

import { DatabaseService } from "../database/database.service.js";
import { hashPassword, verifyPassword } from "./password.js";
import { isRole, Role } from "./role.js";

export interface User {
  readonly id: number;
  readonly username: string;
  readonly displayName: string;
  readonly active: boolean;
  readonly createdAt: string;
  readonly lastLoginAt: string;
  readonly roles: readonly Role[];
}

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  password_hash: string;
  active: number;
  created_at: string;
  last_login_at: string;
}

function rolesOf(sqlite: DatabaseService["sqlite"], userId: number): Role[] {
  return (
    sqlite.prepare("SELECT role FROM user_roles WHERE user_id = ?").all(userId) as {
      role: string;
    }[]
  )
    .map((r) => r.role)
    .filter(isRole);
}

function toUser(sqlite: DatabaseService["sqlite"], row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    active: row.active === 1,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
    roles: rolesOf(sqlite, row.id),
  };
}

/**
 * User accounts and their roles (anreise/db.py has no equivalent: the Flask
 * app used two shared passwords). Tablet accounts are devices, not people:
 * there is no link between this table and `employees`.
 */
@Injectable()
export class UsersService {
  constructor(private readonly database: DatabaseService) {}

  private get sqlite(): DatabaseService["sqlite"] {
    return this.database.sqlite;
  }

  count(): number {
    return (this.sqlite.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
  }

  /** For the admin Users page: refuse to deactivate or de-role the last active admin, or lock everyone out. */
  countActiveAdmins(): number {
    return (
      this.sqlite
        .prepare(
          "SELECT COUNT(DISTINCT u.id) AS n FROM users u JOIN user_roles r ON r.user_id = u.id" +
            " WHERE u.active = 1 AND r.role = ?",
        )
        .get(Role.Admin) as { n: number }
    ).n;
  }

  findByUsername(username: string): User | undefined {
    const row = this.sqlite
      .prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE")
      .get(username) as UserRow | undefined;
    return row && toUser(this.sqlite, row);
  }

  findById(id: number): User | undefined {
    const row = this.sqlite.prepare("SELECT * FROM users WHERE id = ?").get(id) as
      | UserRow
      | undefined;
    return row && toUser(this.sqlite, row);
  }

  list(): User[] {
    const rows = this.sqlite.prepare("SELECT * FROM users ORDER BY username").all() as UserRow[];
    return rows.map((row) => toUser(this.sqlite, row));
  }

  /**
   * Creates a user with the given roles and verifies the given password
   * against it (used for login). Returns the user on success, undefined on a
   * wrong password or unknown/deactivated user. Never reveals which case it was.
   */
  async verifyLogin(username: string, password: string): Promise<User | undefined> {
    const row = this.sqlite
      .prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE")
      .get(username) as UserRow | undefined;
    // Hash a dummy password even for an unknown user, so the response time does not reveal that
    const ok = await verifyPassword(row?.password_hash ?? DUMMY_HASH, password);
    if (!row || !ok || row.active !== 1) {
      return undefined;
    }
    return toUser(this.sqlite, row);
  }

  async create(input: {
    username: string;
    displayName?: string;
    password: string;
    roles: readonly Role[];
    now: string;
  }): Promise<User> {
    const passwordHash = await hashPassword(input.password);
    const insertUser = this.sqlite.prepare(
      "INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)",
    );
    const insertRole = this.sqlite.prepare("INSERT INTO user_roles (user_id, role) VALUES (?, ?)");
    const id = this.sqlite.transaction(() => {
      const result = insertUser.run(
        input.username,
        input.displayName ?? "",
        passwordHash,
        input.now,
      );
      for (const role of input.roles) {
        insertRole.run(result.lastInsertRowid, role);
      }
      return result.lastInsertRowid as number;
    })();
    const user = this.findById(id);
    if (!user) {
      throw new Error("user not found right after creation");
    }
    return user;
  }

  setRoles(userId: number, roles: readonly Role[]): void {
    this.sqlite.transaction(() => {
      this.sqlite.prepare("DELETE FROM user_roles WHERE user_id = ?").run(userId);
      const insert = this.sqlite.prepare("INSERT INTO user_roles (user_id, role) VALUES (?, ?)");
      for (const role of roles) {
        insert.run(userId, role);
      }
    })();
  }

  setActive(userId: number, active: boolean): void {
    this.sqlite.prepare("UPDATE users SET active = ? WHERE id = ?").run(active ? 1 : 0, userId);
  }

  async resetPassword(userId: number, password: string): Promise<void> {
    const passwordHash = await hashPassword(password);
    this.sqlite
      .prepare("UPDATE users SET password_hash = ? WHERE id = ?")
      .run(passwordHash, userId);
  }

  recordLogin(userId: number, now: string): void {
    this.sqlite.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(now, userId);
  }
}

// A real argon2id hash (so verify() does real work, not an instant parse
// error) that no password will ever match, used to keep verifyLogin's timing
// the same whether or not the username exists.
const DUMMY_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$RfrIAYqHmagThJJ3dkfB3g$SLX9AUWF0jubDTF6N+h0q9cr2fjCFrieK9EGMl1FfR0";
