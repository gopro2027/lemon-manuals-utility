import path from "node:path";
import Database from "better-sqlite3";
import { decodePath, type Archive } from "../archive/archive";
import { MissingBlockError } from "../archive/mtbl";
import { config } from "../config";
import type { Db } from "../db";
import { getVehicle } from "../vehicles/resolver";
import { componentOf, normalizeOem, parsePartsTable } from "./table";

/** A separate file, so the long parts scan never blocks searches. Vehicle ids refer to app.db. */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS part(id INTEGER PRIMARY KEY, oem TEXT NOT NULL, maker TEXT NOT NULL, UNIQUE(oem, maker));
CREATE TABLE IF NOT EXISTS name(id INTEGER PRIMARY KEY, component TEXT NOT NULL, detail TEXT NOT NULL, UNIQUE(component, detail));
CREATE TABLE IF NOT EXISTS use(part_id INTEGER, vehicle_id INTEGER, name_id INTEGER, PRIMARY KEY(part_id, vehicle_id, name_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS scanned(vehicle_id INTEGER PRIMARY KEY, missing INTEGER NOT NULL);
`;

export function openPartsDb(file: string): Db {
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("busy_timeout = 10000");
  db.exec(SCHEMA);
  return db;
}

const g = globalThis as unknown as { __parts?: Db };
export function partsDb(): Db {
  return (g.__parts ??= openPartsDb(path.join(/* turbopackIgnore: true */ config.dataDir, "parts.db")));
}

export interface ScanProgress { done: number; total: number; parts: number; missing: number }

/** Reads every parts table once. Safe to stop and restart: finished cars are skipped, cars with undownloaded pages are retried. */
export async function scanParts(app: Db, parts: Db, archive: Archive, onProgress: (p: ScanProgress) => void, stop?: AbortSignal, batchSize = 100): Promise<ScanProgress> {
  parts.pragma("cache_size = -200000");
  const finished = new Set(parts.prepare("SELECT vehicle_id FROM scanned WHERE missing = 0").pluck().all() as number[]);
  // Only CHARM lists part numbers. Archive order keeps hard drive seeks down.
  const all = app.prepare("SELECT id FROM vehicle WHERE db = 'charm' ORDER BY db_make, uri").pluck().all() as number[];
  const todo = all.filter((id) => !finished.has(id));
  const partIds = new Map<string, number>();
  const nameIds = new Map<string, number>();
  for (const r of parts.prepare("SELECT id, oem, maker FROM part").iterate() as Iterable<{ id: number; oem: string; maker: string }>) partIds.set(`${r.oem}\t${r.maker}`, r.id);
  for (const r of parts.prepare("SELECT id, component, detail FROM name").iterate() as Iterable<{ id: number; component: string; detail: string }>) nameIds.set(`${r.component}\t${r.detail}`, r.id);
  const addPart = parts.prepare("INSERT INTO part(oem, maker) VALUES (?, ?)");
  const addName = parts.prepare("INSERT INTO name(component, detail) VALUES (?, ?)");
  const addUse = parts.prepare("INSERT OR IGNORE INTO use VALUES (?, ?, ?)");
  const addDone = parts.prepare("INSERT OR REPLACE INTO scanned VALUES (?, ?)");
  const intern = (map: Map<string, number>, add: typeof addPart, a: string, b: string) => {
    const k = `${a}\t${b}`;
    let id = map.get(k);
    if (id === undefined) map.set(k, (id = Number(add.run(a, b).lastInsertRowid)));
    return id;
  };
  const p: ScanProgress = { done: all.length - todo.length, total: all.length, parts: partIds.size, missing: 0 };

  for (let i = 0; i < todo.length && !stop?.aborted; i += batchSize) {
    const batch = todo.slice(i, i + batchSize);
    const missing = new Map(batch.map((id) => [id, 0]));
    const where = new Map<string, [vehicle: number, component: string][]>();
    for (const id of batch) {
      const list = archive.listParts(getVehicle(app, id)!);
      missing.set(id, list.missing);
      for (const { path: at, key } of list.pages) {
        const use: [number, string] = [id, componentOf(decodePath(at))];
        const seen = where.get(key);
        if (seen) seen.push(use);
        else where.set(key, [use]);
      }
      await new Promise((r) => setImmediate(r));
    }
    const found: [ReturnType<typeof parsePartsTable>, [number, string][]][] = [];
    for (const key of [...where.keys()].sort()) {
      const uses = where.get(key)!;
      try {
        const html = archive.html("charm", key);
        if (html) found.push([parsePartsTable(html), uses]);
      } catch (e) {
        if (!(e instanceof MissingBlockError)) throw e;
        for (const [id] of uses) missing.set(id, missing.get(id)! + 1);
      }
    }
    parts.transaction(() => {
      for (const [rows, uses] of found)
        for (const r of rows) {
          const part = intern(partIds, addPart, r.oem, r.maker);
          for (const [id, component] of uses) addUse.run(part, id, intern(nameIds, addName, component, r.detail));
        }
      for (const [id, n] of missing) addDone.run(id, n);
    })();
    p.done += batch.length;
    p.parts = partIds.size;
    p.missing += [...missing.values()].filter(Boolean).length;
    onProgress(p);
  }
  return p;
}

export interface Usage {
  make: string;
  model: string;
  years: number[];
  /** How this car's parts table describes the part */
  labels: string[];
  vehicleIds: number[];
}

/** Every car whose parts table lists this exact number, grouped by model. Models with the most listings come first. */
export function usedOn(app: Db, parts: Db, oem: string): { makers: string[]; cars: Usage[] } {
  const rows = parts.prepare(
    `SELECT u.vehicle_id id, p.maker, n.component, n.detail FROM part p JOIN use u ON u.part_id = p.id JOIN name n ON n.id = u.name_id WHERE p.oem = ?`,
  ).all(normalizeOem(oem)) as { id: number; maker: string; component: string; detail: string }[];
  const cars = new Map<number, { make: string; model: string; year: number }>();
  for (const v of app.prepare("SELECT id, make, model, year FROM vehicle WHERE id IN (SELECT value FROM json_each(?))")
    .all(JSON.stringify([...new Set(rows.map((r) => r.id))])) as { id: number; make: string; model: string; year: number }[]) cars.set(v.id, v);
  const groups = new Map<string, Usage>();
  for (const r of rows) {
    const v = cars.get(r.id);
    if (!v) continue;
    const k = `${v.make}\t${v.model}`;
    let u = groups.get(k);
    if (!u) groups.set(k, (u = { make: v.make, model: v.model, years: [], labels: [], vehicleIds: [] }));
    if (!u.years.includes(v.year)) u.years.push(v.year);
    if (!u.vehicleIds.includes(r.id)) u.vehicleIds.push(r.id);
    const label = [r.component, r.detail].filter(Boolean).join(": ");
    if (!u.labels.includes(label)) u.labels.push(label);
  }
  const list = [...groups.values()];
  for (const u of list) u.years.sort((a, b) => a - b);
  list.sort((a, b) => b.vehicleIds.length - a.vehicleIds.length || a.model.localeCompare(b.model));
  return { makers: [...new Set(rows.map((r) => r.maker))], cars: list };
}

export function scanState(app: Db, parts: Db): { scanned: number; total: number } {
  return {
    scanned: parts.prepare("SELECT count(*) FROM scanned").pluck().get() as number,
    total: app.prepare("SELECT count(*) FROM vehicle WHERE db = 'charm'").pluck().get() as number,
  };
}
