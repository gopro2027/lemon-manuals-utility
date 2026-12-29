import { decodePath, type Archive, type PageRef, type VehicleRef } from "../archive/archive";
import { htmlToText } from "../archive/html";
import { MissingBlockError } from "../archive/mtbl";
import type { Db } from "../db";

export type Kind = "parts" | "labor" | "bulletin" | "dtc" | "diagram" | "spec" | "procedure" | "other";

export function pageKind(path: string): Kind {
  const c = decodePath(path);
  const p = c.join("/");
  if (/Parts Information/i.test(p)) return "parts";
  if (/Labor Times/i.test(p)) return "labor";
  if (/Technical Service Bulletins|Recalls|Campaign/i.test(p)) return "bulletin";
  if (/Trouble Code|Code Charts|(^|\/)[PBCU][0-3][0-9A-F]{3}\b/i.test(p)) return "dtc";
  if (/Diagram|Location/i.test(p)) return "diagram";
  if (/Specification|Capacity|Capacities|Fluid/i.test(p)) return "spec";
  if (/Service and Repair|Procedure|Removal|Replacement|Overhaul|Installation|Adjustment|Testing and Inspection/i.test(p)) return "procedure";
  return "other";
}

export interface IndexStats {
  pages: number;
  indexed: number;
  missing: number;
  ms: number;
}

const REFRESH_MS = 10 * 60_000;
const running = new Map<number, Promise<IndexStats>>();

/** Index one vehicle's text. Yields to the event loop so the server stays responsive. */
export function indexVehicle(db: Db, archive: Archive, v: VehicleRef & { id: number }): Promise<IndexStats> {
  const active = running.get(v.id);
  const done = db.prepare(
    "SELECT indexed_at at, index_missing missing, (SELECT count(*) FROM page WHERE vehicle_id = vehicle.id) n FROM vehicle WHERE id = ? AND indexed_at IS NOT NULL",
  ).get(v.id) as { at: number; missing: number; n: number } | undefined;
  if (done) {
    // Already searchable. If the archive was still downloading, look for new pages now and then without holding up the search.
    if (done.missing && !active && Date.now() - done.at > REFRESH_MS) start(db, archive, v).catch(() => {});
    return Promise.resolve({ pages: 0, indexed: done.n, missing: done.missing, ms: 0 });
  }
  return active ?? start(db, archive, v);
}

function start(db: Db, archive: Archive, v: VehicleRef & { id: number }): Promise<IndexStats> {
  const job = build(db, archive, v).finally(() => running.delete(v.id));
  running.set(v.id, job);
  return job;
}

async function build(db: Db, archive: Archive, v: VehicleRef & { id: number }): Promise<IndexStats> {
  const t = performance.now();
  const list = archive.listPages(v);
  let missing = list.missing;

  // One entry per unique page. The shortest path is the most general place it appears.
  const byKey = new Map<string, PageRef>();
  for (const p of list.pages) {
    if (!p.path) continue; // the vehicle's front page has no manual content
    const seen = byKey.get(p.key);
    // A page that is also filed under this exact vehicle does not need the "other variant" note
    if (!seen || Number(!!p.about) - Number(!!seen.about) < 0 || (!!p.about === !!seen.about && p.path.length < seen.path.length)) byKey.set(p.key, p);
  }
  const known = new Set(db.prepare("SELECT key FROM page WHERE vehicle_id = ?").pluck().all(v.id) as string[]);
  // Reading in key order keeps hard drive seeks down.
  const todo = [...byKey].filter(([key]) => !known.has(key)).sort(([a], [b]) => (a < b ? -1 : 1));

  const add = db.prepare(
    "INSERT OR IGNORE INTO page(vehicle_id, scope, path, key, kind, crumbs, body, images, note) VALUES (?,?,?,?,?,?,?,?,?)",
  );
  let indexed = known.size;
  for (let i = 0; i < todo.length; i += 100) {
    const rows: unknown[][] = [];
    for (const [key, { path, about }] of todo.slice(i, i + 100)) {
      try {
        const html = archive.html(v.db, key);
        if (!html) continue; // vehicle roots and other non-content entries
        const { text, images, navOnly } = htmlToText(html);
        if (navOnly || (!text && !images.length)) continue;
        rows.push([v.id, `v${v.id}`, path, key, pageKind(path), decodePath(path).join(" > "), text, JSON.stringify(images),
          about ? `About a different variant${about.names.length ? `: ${about.names.join(", ")}` : ""}` : ""]);
      } catch (e) {
        if (!(e instanceof MissingBlockError)) throw e;
        missing++;
      }
    }
    db.transaction(() => rows.forEach((r) => add.run(...r)))();
    indexed += rows.length;
    await new Promise((r) => setImmediate(r));
  }
  db.prepare("UPDATE vehicle SET indexed_at = ?, index_missing = ? WHERE id = ?").run(Date.now(), missing, v.id);
  return { pages: list.pages.length, indexed, missing, ms: Math.round(performance.now() - t) };
}

