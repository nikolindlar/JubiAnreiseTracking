import { createHash } from "node:crypto";

import { Injectable } from "@nestjs/common";
import type { Session as FastifySessionData } from "fastify";

import { ClockService } from "../common/clock/clock.service.js";
import { DatabaseService } from "../database/database.service.js";

type Callback = (err?: unknown) => void;
type GetCallback = (err: unknown, result?: FastifySessionData | null) => void;

interface SessionRow {
  user_id: number | null;
  data: string;
  expires_at: string;
}

/** Where @fastify/session keeps a session's generation in the serialized data (its lib/sessionMetadata.js). */
const SESSION_METADATA_KEY = "__fastifySessionMetadata";

/** Never store the raw session id: a leaked DB row must not be a usable session token. */
function hashSessionId(sessionId: string): string {
  return createHash("sha256").update(sessionId).digest("hex");
}

/**
 * @fastify/session store, backed by the `sessions` table, so a
 * session can be revoked (delete the row) and survives a server restart.
 * Flask's signed-cookie sessions had no equivalent.
 */
@Injectable()
export class SqliteSessionStore {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: ClockService,
  ) {}

  /**
   * Deliberately not session.cookie.expires: that Date is computed by
   * @fastify/session from the real wall clock (new Date(Date.now() + ms)), so
   * using it here would make revocation-expiry depend on real time even when
   * ClockService is pinned in tests. originalMaxAge is a plain duration, set
   * by auth.controller.ts's session.options({ maxAge }) at login.
   */
  private expiresAt(session: FastifySessionData): Temporal.Instant {
    const maxAge = session.cookie.originalMaxAge;
    // No fixed duration (e.g. a browser-session cookie): treat as "soon", never as "forever"
    return maxAge
      ? this.clock.instant().add({ milliseconds: maxAge })
      : this.clock.instant().add({ hours: 24 });
  }

  private write(sessionId: string, session: FastifySessionData): void {
    const userId = (session as { userId?: number }).userId ?? null;
    const deviceLabel = (session as { deviceLabel?: string }).deviceLabel ?? "";
    this.database.sqlite
      .prepare(
        "INSERT INTO sessions (id_hash, user_id, data, expires_at, created_at, device_label)" +
          " VALUES (?, ?, ?, ?, ?, ?)" +
          " ON CONFLICT(id_hash) DO UPDATE SET" +
          "   user_id = excluded.user_id, data = excluded.data, expires_at = excluded.expires_at," +
          "   device_label = CASE WHEN excluded.device_label = '' THEN device_label ELSE excluded.device_label END",
      )
      .run(
        hashSessionId(sessionId),
        userId,
        JSON.stringify(session),
        this.expiresAt(session).toString(),
        this.clock.instant().toString(),
        deviceLabel,
      );
  }

  // Arrow properties: @fastify/session calls these detached from the store instance
  // (`store.set`, not `store.set.bind(store)`), so a regular method would lose `this`.
  set = (sessionId: string, session: FastifySessionData, callback: Callback): void => {
    try {
      this.write(sessionId, session);
      callback();
    } catch (error) {
      callback(error);
    }
  };

  /**
   * Saves an already persisted session only if its row still exists, has not expired and still holds the
   * generation this request loaded (@fastify/session regenerates by keeping the store id and bumping the
   * generation). Otherwise a request still in flight during a logout, revoke or deactivation would write the
   * deleted row back. ENOENT tells the plugin to drop the session and clear the cookie.
   */
  compareAndSet = (
    sessionId: string,
    expectedGeneration: string,
    session: FastifySessionData,
    callback: Callback,
  ): void => {
    try {
      const swapped = this.database.sqlite.transaction(() => {
        const row = this.database.sqlite
          .prepare("SELECT data, expires_at FROM sessions WHERE id_hash = ?")
          .get(hashSessionId(sessionId)) as Pick<SessionRow, "data" | "expires_at"> | undefined;
        if (
          !row ||
          Temporal.Instant.compare(Temporal.Instant.from(row.expires_at), this.clock.instant()) <= 0
        ) {
          return false;
        }
        const stored = JSON.parse(row.data) as { [SESSION_METADATA_KEY]?: { generation?: string } };
        if ((stored[SESSION_METADATA_KEY]?.generation ?? sessionId) !== expectedGeneration) {
          return false;
        }
        this.write(sessionId, session);
        return true;
      })();
      callback(
        swapped
          ? undefined
          : Object.assign(new Error("The session does not exist or has changed"), {
              code: "ENOENT",
            }),
      );
    } catch (error) {
      callback(error);
    }
  };

  get = (sessionId: string, callback: GetCallback): void => {
    try {
      const row = this.database.sqlite
        .prepare("SELECT user_id, data, expires_at FROM sessions WHERE id_hash = ?")
        .get(hashSessionId(sessionId)) as SessionRow | undefined;
      if (!row) {
        callback(null, null);
        return;
      }
      if (
        Temporal.Instant.compare(Temporal.Instant.from(row.expires_at), this.clock.instant()) <= 0
      ) {
        this.destroy(sessionId, () => callback(null, null));
        return;
      }
      callback(null, JSON.parse(row.data) as FastifySessionData);
    } catch (error) {
      callback(error);
    }
  };

  destroy = (sessionId: string, callback: Callback): void => {
    try {
      this.database.sqlite
        .prepare("DELETE FROM sessions WHERE id_hash = ?")
        .run(hashSessionId(sessionId));
      callback();
    } catch (error) {
      callback(error);
    }
  };

  /** For the admin "sessions per device" view and tests. idHash never reveals the raw session id. */
  listForUser(
    userId: number,
  ): { idHash: string; createdAt: string; expiresAt: string; deviceLabel: string }[] {
    return this.database.sqlite
      .prepare(
        "SELECT id_hash AS idHash, created_at AS createdAt, expires_at AS expiresAt, device_label AS deviceLabel" +
          " FROM sessions WHERE user_id = ? ORDER BY created_at DESC",
      )
      .all(userId) as {
      idHash: string;
      createdAt: string;
      expiresAt: string;
      deviceLabel: string;
    }[];
  }

  /** Revokes one session by its idHash (from listForUser), e.g. an admin kicking a single device. */
  revoke(idHash: string): void {
    this.database.sqlite.prepare("DELETE FROM sessions WHERE id_hash = ?").run(idHash);
  }

  /**
   * Revokes every session of a user, e.g. right after deactivating their account or resetting their password.
   * `keepSessionId` spares one (raw) session id: the admin's own, when they reset their own password.
   */
  revokeAllForUser(userId: number, keepSessionId?: string): void {
    const keep = keepSessionId === undefined ? "" : hashSessionId(keepSessionId);
    this.database.sqlite
      .prepare("DELETE FROM sessions WHERE user_id = ? AND id_hash != ?")
      .run(userId, keep);
  }

  deleteExpired(): number {
    return this.database.sqlite
      .prepare("DELETE FROM sessions WHERE expires_at <= ?")
      .run(this.clock.instant().toString()).changes;
  }
}
