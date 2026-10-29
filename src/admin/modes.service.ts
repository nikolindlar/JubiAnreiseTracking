import { Injectable } from "@nestjs/common";

import { DatabaseService } from "../database/database.service.js";

export interface Mode {
  readonly id: number;
  readonly label: string;
  readonly icon: string;
  readonly factorG: number;
  readonly source: string;
  readonly sort: number;
  readonly active: boolean;
  readonly isBaseline: boolean;
  readonly isGreen: boolean;
  readonly isHuman: boolean;
}

interface ModeRow {
  id: number;
  label: string;
  icon: string;
  factor_g: number;
  source: string;
  sort: number;
  active: number;
  is_baseline: number;
  is_green: number;
  is_human: number;
}

function toMode(row: ModeRow): Mode {
  return {
    id: row.id,
    label: row.label,
    icon: row.icon,
    factorG: row.factor_g,
    source: row.source,
    sort: row.sort,
    active: row.active === 1,
    isBaseline: row.is_baseline === 1,
    isGreen: row.is_green === 1,
    isHuman: row.is_human === 1,
  };
}

export interface ModeUpdate {
  readonly label: string;
  readonly icon: string;
  readonly factorG: number;
  readonly source: string;
  readonly active: boolean;
  readonly isGreen: boolean;
  readonly isHuman: boolean;
  readonly isBaseline: boolean;
}

/** anreise/db.py's modes table access (transport modes and their CO2 factors/flags). */
@Injectable()
export class ModesService {
  constructor(private readonly database: DatabaseService) {}

  private get sqlite(): DatabaseService["sqlite"] {
    return this.database.sqlite;
  }

  list(): Mode[] {
    const rows = this.sqlite.prepare("SELECT * FROM modes ORDER BY sort").all() as ModeRow[];
    return rows.map(toMode);
  }

  /** Setting isBaseline moves the single "everyone by car" comparison mode to this one (exclusive). */
  update(id: number, input: ModeUpdate): void {
    const run = this.sqlite.transaction(() => {
      this.sqlite
        .prepare(
          "UPDATE modes SET label = ?, icon = ?, factor_g = ?, source = ?, active = ?, is_green = ?, is_human = ? WHERE id = ?",
        )
        .run(
          input.label,
          input.icon,
          input.factorG,
          input.source,
          input.active ? 1 : 0,
          input.isGreen ? 1 : 0,
          input.isHuman ? 1 : 0,
          id,
        );
      if (input.isBaseline) {
        this.sqlite.prepare("UPDATE modes SET is_baseline = (id = ?)").run(id);
      }
    });
    run();
  }
}
