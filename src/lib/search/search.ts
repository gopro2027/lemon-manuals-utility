import { createHash } from "node:crypto";
import type { Db } from "../db";
import { codesIn } from "../codes";
import type { Llm } from "../llm/llm";
import type { Kind } from "./indexer";
import { isSchedule, labelSchedule, onlyItem, scheduleMatch, scheduleQuestion } from "./schedule";

export interface Hit {
  id: number;
  path: string;
  crumbs: string;
  kind: Kind;
  snippet: string;
  images: string[];
  /** Warning when the page is about a different variant */
  note: string;
}
type Row = Omit<Hit, "images"> & { images: string; body: string; score: number; pin?: boolean };

const STOP = new Set(("a an and are at be by can do does for from how i in is it its me my need of on or part number " +
  "please should show tell that the there this to what whats when where which with you your find get number").split(" "));

/** Words owners use, mapped to words the manuals use. */
export const SYNONYMS: Record<string, string[]> = {
  rotor: ["disc"], disc: ["rotor"], shock: ["absorber", "strut"], strut: ["shock"], cv: ["axle", "driveshaft"],
  ac: ["conditioning"], gas: ["fuel"], tranny: ["transmission", "transaxle"], trans: ["transmission", "transaxle"],
  transmission: ["transaxle"], ecu: ["ecm", "pcm"], pcm: ["ecm"], torque: ["tighten", "specifications", "nm"], gasket: ["seal"],
  remove: ["removal"], replace: ["replacement"], install: ["installation"], capacity: ["capacities", "fill"], gap: ["specifications"],
  bulletin: ["tsb"], tsb: ["bulletin"], blinker: ["turn"], hood: ["bonnet"], muffler: ["exhaust"], pads: ["pad", "lining"],
};

export function queryWords(terms: string): string[] {
  const w = terms.toLowerCase().replace(/\ba\/c\b/g, "ac").match(/[a-z0-9]+(?:[.-][a-z0-9]+)*/g) ?? [];
  return [...new Set(w)].filter((t) => !STOP.has(t) && (t.length > 1 || /\d/.test(t)));
}

const quote = (t: string) => `"${t.replace(/"/g, '""')}"`;

/** The kind of page the question is asking for, if it says so. */
export function wantedKinds(terms: string): Kind[] {
  const t = terms.toLowerCase();
  const k: Kind[] = [];
  if (/part (number|no|#)|part#|\boem\b|\bprice\b|\bbuy\b/.test(t)) k.push("parts");
  if (/\b(labor|book time|how long|hours)\b/.test(t)) k.push("labor");
  if (/\b(torque|spec|specs|specification|capacity|gap|clearance|pressure)\b/.test(t)) k.push("spec");
  if (/\b(wiring|diagram|pinout|connector|fuse|location|where)\b/.test(t)) k.push("diagram");
  if (/\b(tsb|bulletin|recall)\b/.test(t)) k.push("bulletin");
  if (/\b[pbcu][0-3][0-9a-f]{3}\b/.test(t)) k.push("dtc");
  if (/\b(replace|remove|removal|install|adjust|bleed|how (do|to)|overhaul)\b/.test(t)) k.push("procedure");
  return k;
}

const CANDIDATES = 100;

export function textSearch(db: Db, vehicleId: number, terms: string): Row[] {
  const words = queryWords(terms);
  if (!words.length) return [];
  const groups = words.map((w) => [w, ...(SYNONYMS[w] ?? [])]);
  const match = `scope:"v${vehicleId}" AND {crumbs body}:(${groups.flat().map(quote).join(" OR ")})`;
  const rows = db
    .prepare(
      `SELECT p.id, p.path, p.crumbs, p.kind, p.images, p.body, p.note, bm25(page_fts, 0, 6, 1) score,
              snippet(page_fts, 2, char(2), char(3), ' … ', 28) snippet
       FROM page_fts JOIN page p ON p.id = page_fts.rowid WHERE page_fts MATCH ? ORDER BY score LIMIT 400`,
    )
    .all(match) as Row[];
  const kinds = wantedKinds(terms);
  const codes = codesIn(terms);
  const schedule = scheduleQuestion(terms);
  const due: { r: Row; miles: number }[] = [];
  for (const r of rows) {
    // The page filed under a trouble code always reaches the model
    if (r.kind !== "bulletin" && codes.some((c) => r.crumbs.split(" > ").slice(-2).join(" ").toUpperCase().includes(c))) r.pin = true;
    if (isSchedule(r.crumbs)) {
      r.body = labelSchedule(r.crumbs, r.body);
      const miles = schedule && scheduleMatch(schedule, r.crumbs, r.body);
      if (miles !== null) due.push({ r, miles });
      if (schedule) r.body = onlyItem(schedule, r.body);
    }
    const crumbs = r.crumbs.toLowerCase();
    const body = r.body.toLowerCase();
    // Reward pages that cover every part of the question over pages that repeat one word.
    let cover = 0;
    for (const g of groups) {
      const stem = (x: string) => (x.length > 4 ? x.replace(/(es|s|ing|ed)$/, "") : x);
      if (g.some((x) => crumbs.includes(stem(x)))) cover += 1;
      else if (g.some((x) => body.includes(stem(x)))) cover += 0.5;
    }
    r.score = (-r.score / 10) * 0.5 + (cover / groups.length) * 3 + (kinds.includes(r.kind) ? 0.8 : 0) - (r.note ? 0.6 : 0);
  }
  // The earliest pages that say to do exactly what was asked always reach the model.
  for (const { r } of due.sort((a, b) => a.miles - b.miles).slice(0, 4)) r.pin = true;
  return rows.sort((a, b) => Number(!!b.pin) - Number(!!a.pin) || b.score - a.score).slice(0, CANDIDATES);
}

/** Chosen pages, in the order given. */
export function pagesById(db: Db, vehicleId: number, ids: number[]): Row[] {
  const get = db.prepare("SELECT id, path, crumbs, kind, images, body, note, '' snippet, 0 score FROM page WHERE id = ? AND vehicle_id = ?");
  return ids.flatMap((id) => (get.get(id, vehicleId) as Row | undefined) ?? []);
}

const cosine = (a: Float32Array, b: Float32Array) => {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i];
    x += a[i] * a[i];
    y += b[i] * b[i];
  }
  return d / (Math.sqrt(x * y) || 1);
};

/** Re-orders the best text hits by meaning. Vectors are cached, so repeat searches are cheap. */
export async function rerank(db: Db, llm: Llm, terms: string, rows: Row[], signal?: AbortSignal): Promise<Row[]> {
  if (rows.length < 2 || !llm.embedModel) return rows;
  const docs = rows.map((r) => `${r.crumbs}\n${r.body.slice(0, 1200)}`);
  const hash = docs.map((d) => createHash("sha1").update(d).digest("hex"));
  const get = db.prepare("SELECT vec FROM embedding WHERE model = ? AND hash = ?").pluck();
  const vecs = hash.map((h): Float32Array | null => {
    const b = get.get(llm.embedModel, h) as Buffer | undefined;
    return b ? new Float32Array(Uint8Array.from(b).buffer) : null;
  });
  const need = vecs.flatMap((v, i) => (v ? [] : [i]));
  const [q, ...fresh] = await llm.embed(
    [`Instruct: Find the car repair manual page that answers the question\nQuery: ${terms}`, ...need.map((i) => docs[i])],
    signal,
  );
  const put = db.prepare("INSERT OR REPLACE INTO embedding VALUES (?,?,?)");
  db.transaction(() =>
    need.forEach((i, n) => {
      vecs[i] = fresh[n];
      put.run(llm.embedModel, hash[i], Buffer.from(fresh[n].buffer, fresh[n].byteOffset, fresh[n].byteLength));
    }),
  )();
  const top = Math.max(...rows.map((r) => r.score)) || 1;
  const mixed = rows.map((r, i) => ({ r, s: cosine(q, vecs[i]!) + 0.35 * (r.score / top) }));
  return mixed.sort((a, b) => Number(!!b.r.pin) - Number(!!a.r.pin) || b.s - a.s).map((x) => x.r);
}

export const toHit = ({ id, path, crumbs, kind, snippet, images, note }: Row): Hit => ({
  id, path, crumbs, kind, snippet, note, images: JSON.parse(images),
});
