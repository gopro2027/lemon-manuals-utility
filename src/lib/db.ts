import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { config } from "./config";

export type Db = Database.Database;

/** Raise this when the page table or what goes into it changes. */
const INDEX_VERSION = 2;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS vehicle(
  id INTEGER PRIMARY KEY, db TEXT NOT NULL, make TEXT NOT NULL, year INTEGER NOT NULL,
  model TEXT NOT NULL, engine TEXT NOT NULL, uri TEXT NOT NULL,
  db_make TEXT NOT NULL, root_uri TEXT, root_link TEXT,
  indexed_at INTEGER, index_missing INTEGER NOT NULL DEFAULT 0,
  UNIQUE(db, uri, year));
CREATE INDEX IF NOT EXISTS vehicle_year_make ON vehicle(year, make);
CREATE INDEX IF NOT EXISTS vehicle_model ON vehicle(model);
CREATE TABLE IF NOT EXISTS garage(
  vehicle_id INTEGER PRIMARY KEY REFERENCES vehicle(id), last_used INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS page(
  id INTEGER PRIMARY KEY, vehicle_id INTEGER NOT NULL REFERENCES vehicle(id),
  scope TEXT NOT NULL, path TEXT NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL,
  crumbs TEXT NOT NULL, body TEXT NOT NULL, images TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  UNIQUE(vehicle_id, key));
CREATE VIRTUAL TABLE IF NOT EXISTS page_fts USING fts5(
  scope, crumbs, body, content='page', content_rowid='id', tokenize='porter unicode61');
CREATE TRIGGER IF NOT EXISTS page_ai AFTER INSERT ON page BEGIN
  INSERT INTO page_fts(rowid, scope, crumbs, body) VALUES (new.id, new.scope, new.crumbs, new.body);
END;
CREATE TRIGGER IF NOT EXISTS page_ad AFTER DELETE ON page BEGIN
  INSERT INTO page_fts(page_fts, rowid, scope, crumbs, body) VALUES ('delete', old.id, old.scope, old.crumbs, old.body);
END;
CREATE TABLE IF NOT EXISTS embedding(model TEXT, hash TEXT, vec BLOB NOT NULL, PRIMARY KEY(model, hash)) WITHOUT ROWID;
`;

export function openDb(file: string): Db {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 10000");
  // Page text can always be rebuilt from the archive, so an old index is dropped instead of migrated.
  if ((db.pragma("user_version", { simple: true }) as number) < INDEX_VERSION) {
    db.exec("DROP TABLE IF EXISTS page_fts; DROP TABLE IF EXISTS page;");
    db.exec(SCHEMA);
    db.exec("UPDATE vehicle SET indexed_at = NULL, index_missing = 0 WHERE indexed_at IS NOT NULL");
    db.pragma(`user_version = ${INDEX_VERSION}`);
  } else db.exec(SCHEMA);
  return db;
}

const g = globalThis as unknown as { __db?: Db };
export function appDb(): Db {
  return (g.__db ??= openDb(path.join(/* turbopackIgnore: true */ config.dataDir, "app.db")));
}
