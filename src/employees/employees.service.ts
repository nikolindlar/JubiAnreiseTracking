import { Injectable } from "@nestjs/common";

import { DatabaseService } from "../database/database.service.js";

export type SelfSignupError = "nameRequired" | "nameTooLong" | "distanceOutOfRange" | "nameTaken";

export interface Employee {
  readonly id: number;
  readonly name: string;
  readonly distanceKm: number;
  readonly active: boolean;
  /** ISO instant of self-signup, empty string = added by an admin. */
  readonly selfAdded: string;
}

interface EmployeeRow {
  id: number;
  name: string;
  distance_km: number;
  active: number;
  self_added: string;
}

function toEmployee(row: EmployeeRow): Employee {
  return {
    id: row.id,
    name: row.name,
    distanceKm: row.distance_km,
    active: row.active === 1,
    selfAdded: row.self_added,
  };
}

/** anreise/db.py's employees table access, plus the self-signup page (add_employee_self). */
@Injectable()
export class EmployeesService {
  // Round-trip (there + back) distance, in km; same bounds as the Flask self-signup page.
  static readonly NAME_MAX_CHARS = 30;
  static readonly DISTANCE_MAX_KM = 400;

  constructor(private readonly database: DatabaseService) {}

  private get sqlite(): DatabaseService["sqlite"] {
    return this.database.sqlite;
  }

  list(): Employee[] {
    const rows = this.sqlite
      .prepare("SELECT * FROM employees ORDER BY name COLLATE NOCASE")
      .all() as EmployeeRow[];
    return rows.map(toEmployee);
  }

  add(name: string, distanceKm: number): void {
    this.sqlite
      .prepare("INSERT INTO employees (name, distance_km) VALUES (?, ?)")
      .run(name, distanceKm);
  }

  update(id: number, name: string, distanceKm: number, active: boolean): void {
    this.sqlite
      .prepare("UPDATE employees SET name = ?, distance_km = ?, active = ? WHERE id = ?")
      .run(name, distanceKm, active ? 1 : 0, id);
  }

  delete(id: number): void {
    // Daily totals keep no employee reference, so earlier bookings are unaffected.
    this.sqlite.prepare("DELETE FROM employees WHERE id = ?").run(id);
  }

  /**
   * The public self-signup page (anreise/db.py's add_employee_self): returns
   * a short error code on failure (translated by the caller - see
   * signup.controller.ts, which needs a literal t() call per code for the
   * i18n key check to see it), or undefined on success. Never links the new
   * row back to anything but the name and distance.
   */
  addSelf(name: string, distanceKm: number, now: string): SelfSignupError | undefined {
    const trimmed = name.trim().replaceAll(/\s+/g, " ");
    if (!trimmed) {
      return "nameRequired";
    }
    if (trimmed.length > EmployeesService.NAME_MAX_CHARS) {
      return "nameTooLong";
    }
    if (
      !Number.isFinite(distanceKm) ||
      distanceKm <= 0 ||
      distanceKm > EmployeesService.DISTANCE_MAX_KM
    ) {
      return "distanceOutOfRange";
    }
    const exists = this.sqlite
      .prepare("SELECT 1 FROM employees WHERE name = ? COLLATE NOCASE")
      .get(trimmed);
    if (exists) {
      return "nameTaken";
    }
    this.sqlite
      .prepare("INSERT INTO employees (name, distance_km, active, self_added) VALUES (?, ?, 1, ?)")
      .run(trimmed, Math.round(distanceKm * 10) / 10, now);
    return undefined;
  }
}
