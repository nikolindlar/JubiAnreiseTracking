import { resolve } from 'node:path';

import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';

import { migrateAndSeed } from './migrate.js';
import * as schema from './schema.js';

export type Db = ReturnType<typeof drizzle<typeof schema>>;

function resolveDbPath(dbPath: string): string {
  return dbPath === ':memory:' ? dbPath : resolve(process.cwd(), dbPath);
}

/**
 * Opens (and migrates/seeds) the SQLite database. Not a Nest provider by
 * itself so tests can open an isolated in-memory database without going
 * through the DI container.
 */
export function openDatabase(dbPath: string): Database.Database {
  const sqlite = new Database(resolveDbPath(dbPath));
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = FULL');
  migrateAndSeed(sqlite);
  return sqlite;
}

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly sqlite: Database.Database;
  readonly db: Db;

  constructor(dbPath: string) {
    this.sqlite = openDatabase(dbPath);
    this.db = drizzle(this.sqlite, { schema });
  }

  onModuleDestroy(): void {
    this.sqlite.close();
  }
}
