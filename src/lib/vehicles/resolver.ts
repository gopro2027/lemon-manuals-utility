import type { Db } from "../db";
import type { DbName, VehicleRef } from "../archive/archive";
import { CHASSIS, COMMON_WORD_MODELS, MAKE_ALIASES } from "./aliases";

export interface Vehicle {
  id: number;
  db: DbName;
  make: string;
  year: number;
  model: string;
  engine: string;
}

export interface Resolution {
  status: "match" | "choose" | "need-year" | "none";
  vehicle: Vehicle | null;
  /** Other plausible vehicles, best first */
  candidates: Vehicle[];
  /** Years available, when the query names a model but no year */
  years: number[];
  /** What is left of the query once the vehicle words are removed */
  terms: string;
}

const COLUMNS = "id, db, make, year, model, engine";
const MAX_CANDIDATES = 40;

/** "F-150" and "f150" both become ["f", "150"]; "2.7L" becomes ["2.7", "l"]. */
export const tokens = (s: string): string[] => s.toLowerCase().match(/\d+\.\d+|\d+|[a-z]+/g) ?? [];

const DRIVE: Record<string, string> = {
  "4wd": "awd", awd: "awd", "4x4": "awd", alltrac: "awd", "2wd": "2wd", "4x2": "2wd", fwd: "2wd", rwd: "2wd",
};
const BODY = new Set(["sedan", "wagon", "coupe", "hatchback", "convertible", "pickup", "crew", "extra"]);

const drives = (text: string): Set<string> => {
  const s = text.toLowerCase().replace(/all[ -]?trac\b/g, "alltrac").replace(/\b4 ?matic\b|\bquattro\b/g, "awd");
  return new Set((s.match(/\b(4wd|awd|4x4|alltrac|2wd|4x2|fwd|rwd)\b/g) ?? []).map((d) => DRIVE[d]));
};

type Model = { make: string; model: string; toks: string[]; years: Set<number> };
const modelCache = new WeakMap<Db, Model[]>();
function models(db: Db): Model[] {
  let m = modelCache.get(db);
  if (!m?.length) {
    const rows = db.prepare("SELECT make, model, group_concat(DISTINCT year) years FROM vehicle GROUP BY make, model").all();
    m = (rows as { make: string; model: string; years: string }[]).map((r) => ({
      make: r.make,
      model: r.model,
      toks: tokens(r.model),
      years: new Set(r.years.split(",").map(Number)),
    }));
    modelCache.set(db, m);
  }
  return m;
}

/** Longest run of a model's leading words found in the query. */
type Hit = { at: number; len: number; chars: number; leading: boolean };
function matchModel(model: string[], query: string[], numberAt: number): Hit | null {
  let best: Hit | null = null;
  for (let start = 0; start < model.length; start++) {
    // A nickname may be a later word of the name ("miata" in "MX-5 Miata"), but not a body style or a short code.
    if (start > 0 && (best || !/^[a-z]{3,}$/.test(model[start]) || COMMON_WORD_MODELS.has(model[start]) || BODY.has(model[start]))) continue;
    for (let at = 0; at < query.length; at++) {
      let len = 0;
      while (start + len < model.length && query[at + len] === model[start + len]) len++;
      const chars = query.slice(at, at + len).join("").length;
      const onlyDigits = len > 0 && query.slice(at, at + len).every((t) => /^[\d.]+$/.test(t));
      // "3" is a model only directly after the make ("mazda 3")
      const min = !onlyDigits ? 2 : at === numberAt ? 1 : 3;
      if (chars >= min && (!best || chars > best.chars)) best = { at, len, chars, leading: start === 0 };
    }
  }
  return best;
}

export function resolveVehicle(db: Db, query: string, garage: number[] = []): Resolution {
  const words = query.trim().split(/\s+/).filter(Boolean);
  const toks: string[] = [];
  const wordOf: number[] = [];
  words.forEach((w, i) => {
    for (const t of tokens(w)) {
      toks.push(t);
      wordOf.push(i);
    }
  });
  const used = new Set<number>(); // word indexes that describe the vehicle
  const none = (): Resolution => ({ status: "none", vehicle: null, candidates: [], years: [], terms: query.trim() });

  // Year: "1989", "'89", or "89" directly before the make or model.
  let year: number | null = null;
  const full = (yy: number) => (yy >= 60 ? 1900 + yy : 2000 + yy);
  words.forEach((w, i) => {
    const m = /^(19[6-9]\d|20[0-3]\d)[,.]?$/.exec(w) ?? /^['’](\d\d)$/.exec(w);
    if (m && year === null) {
      year = m[1].length === 2 ? full(Number(m[1])) : Number(m[1]);
      used.add(i);
    }
  });

  // Make
  const all = models(db);
  // Names change over time ("Impreza WRX" became "WRX"), so only consider names sold in the stated year.
  const list = year === null ? all : all.filter((m) => m.years.has(year!));
  const makes = new Map([...new Set(all.map((m) => m.make))].map((m) => [tokens(m).join(" "), m]));
  let make: string | null = null;
  let makeWord = -1;
  for (let i = 0; i < words.length && !make; i++) {
    const w = tokens(words[i]).join(" ");
    const pair = i + 1 < words.length ? `${w} ${tokens(words[i + 1]).join(" ")}` : "";
    if (makes.has(pair)) {
      make = makes.get(pair)!;
      used.add(i).add(i + 1);
    } else if (makes.has(w) || (Object.hasOwn(MAKE_ALIASES, w) && [...makes.values()].includes(MAKE_ALIASES[w]))) {
      make = makes.get(w) ?? MAKE_ALIASES[w];
      used.add(i);
    }
    if (make) makeWord = i;
  }

  // Chassis code, then model name
  let hints = "";
  let range: [number, number] | null = null;
  let picked: { make: string; model: string }[] = [];
  let modelWord = -1;
  let modelToks: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const code = words[i].toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!Object.hasOwn(CHASSIS, code)) continue;
    const a = CHASSIS[code];
    make = a.make;
    range = a.years;
    hints = a.hints ?? "";
    picked = list.filter((m) => m.make === a.make && a.model.test(m.model));
    used.add(i);
    modelWord = i;
    // The model may be named as well ("ae95 corolla")
    words.forEach((w, j) => {
      if (a.model.test(w)) used.add(j);
    });
    break;
  }
  if (!picked.length) {
    const numberAt = make ? wordOf.indexOf(makeWord + tokens(make).length) : -1;
    const find = (q: string[]) => {
      const hits = list
        .filter((m) => !make || m.make === make)
        .map((m) => ({ m, hit: matchModel(m.toks, q, numberAt) }))
        .filter((x) => x.hit !== null) as { m: Model; hit: Hit }[];
      const plain = hits.filter(({ hit }) => {
        const matched = q.slice(hit.at, hit.at + hit.len);
        const weak = matched.every((t) => COMMON_WORD_MODELS.has(t) || /^[\d.]+$/.test(t));
        // The year itself is not a model ("2000" is an Alfa Romeo)
        // The make alone is not a model either ("Chevy" vs "Chevy Express"), but "ram 1500" is.
        if (used.has(wordOf[hit.at]) && !(make && wordOf[hit.at] === makeWord && wordOf[hit.at + hit.len - 1] > makeWord)) return false;
        if (matched.length === 1 && matched[0] === "spark" && /^plugs?$/.test(q[hit.at + 1] ?? "")) return false;
        return !weak || (make !== null && wordOf[hit.at] !== makeWord) || (year !== null && !matched.every((t) => /^[\d.]+$/.test(t)));
      });
      const strong = plain.filter(({ hit }) => q.slice(hit.at, hit.at + hit.len).some((t) => /[a-z]/.test(t) && !COMMON_WORD_MODELS.has(t)));
      const kept = strong.length ? strong : plain;
      const leading = kept.filter((x) => x.hit.leading);
      if (leading.length) return leading;
      // Matched on a later word only ("miata", "wrx"): trust it only if it points at a single make, unlike "turbo".
      return new Set(kept.map((x) => x.m.make)).size === 1 ? kept : [];
    };
    let hits = find(toks);
    if (!hits.length && (make || year !== null)) {
      // One-letter typos, only when something else already says this is a vehicle
      const vocab = new Set(list.filter((m) => !make || m.make === make).flatMap((m) => m.toks).filter((t) => t.length >= 4 && !COMMON_WORD_MODELS.has(t)));
      const fixed = toks.map((t) => (t.length < 4 || vocab.has(t) ? t : ([...vocab].find((v) => oneEdit(t, v)) ?? t)));
      if (fixed.some((t, i) => t !== toks[i])) {
        toks.splice(0, toks.length, ...fixed);
        hits = find(toks);
      }
    }
    if (hits.length) {
      const top = hits.reduce((a, b) => (b.hit.chars > a.hit.chars ? b : a));
      const same = hits.filter((x) => x.hit.at === top.hit.at);
      picked = same.map((x) => x.m);
      modelWord = wordOf[top.hit.at];
      modelToks = toks.slice(top.hit.at, top.hit.at + top.hit.len);
      for (let i = top.hit.at; i < top.hit.at + top.hit.len; i++) used.add(wordOf[i]);
    }
  }
  if (!picked.length) return none();

  if (year === null) {
    const before = Math.min(...[makeWord, modelWord].filter((i) => i >= 0)) - 1;
    const m = before >= 0 ? /^(\d\d)$/.exec(words[before]) : null;
    if (m) {
      year = full(Number(m[1]));
      used.add(before);
    }
  }

  const by = db.prepare(`SELECT ${COLUMNS} FROM vehicle WHERE make = ? AND model = ?`);
  let cars = picked.flatMap((p) => by.all(p.make, p.model) as Vehicle[]);
  if (range) cars = cars.filter((c) => c.year >= range![0] && c.year <= range![1]);
  if (year !== null) cars = cars.filter((c) => c.year === year);
  if (!cars.length) return none();

  // Score variants on the remaining vehicle words
  const wantDrive = drives(`${query} ${hints}`);
  const extra = [
    ...toks.filter((_, i) => !used.has(wordOf[i]) || modelToks.includes(toks[i])),
    ...tokens(hints).filter((t) => BODY.has(t)),
  ];
  const squash = (w: string) => w.toLowerCase().replace(/[^a-z0-9.]/g, "");
  const loose = words.filter((_, i) => !used.has(i)).map(squash).filter((w) => w.length > 1);
  const scored = cars.map((car) => {
    const name = `${car.model} ${car.engine}`;
    const ct = new Set(tokens(name.replace(/\bDSL\b/g, "diesel")));
    const joined = new Set(name.split(/[\s,()]+/).map(squash));
    let score = 0;
    for (const t of new Set(extra)) if (ct.has(t)) score += t.includes(".") ? 2 : 1;
    for (const w of loose) if (joined.has(w) && !ct.has(w)) score += 1; // "gts" for "GT-S", "22re" for "22-RE"
    // Many LEMON names leave the engine size out. That is unknown, not a mismatch.
    if (extra.some((t) => t.includes(".")) && ![...ct].some((t) => t.includes("."))) score += 1.5;
    const has = drives(name);
    for (const d of wantDrive) score += has.has(d) ? 2 : has.size ? -2 : 0;
    return { car, score };
  });
  scored.sort((a, b) => b.score - a.score || b.car.year - a.car.year || a.car.db.localeCompare(b.car.db));

  // Words that picked the variant are not search terms
  const best = new Set(tokens(`${scored[0].car.model} ${scored[0].car.engine}`));
  const sizes = new Set(cars.flatMap((c) => tokens(`${c.model} ${c.engine}`).filter((t) => t.includes("."))));
  const shared = scored.filter((s) => s.score === scored[0].score).map((s) => new Set(tokens(`${s.car.model} ${s.car.engine}`)));
  // "le", "grand touring": trim names carried by every best match, unless the word is also a part or system
  const isTrim = (t: string, next = "") =>
    shared.every((c) => c.has(t)) && !modelToks.includes(t) && !/^(turbo|front|rear|engine?|eng|trans|extended|cab|fuel|flex|hybrid|diesel|cvt)$/.test(t) &&
    !(/^(automatic|standard|manual)$/.test(t) && /^trans/i.test(next));
  words.forEach((w, i) => {
    if (used.has(i)) return;
    const t = tokens(w);
    const isDrive = drives(w).size > 0 || /^all-?trac$/i.test(w);
    const isEngine = /\d/.test(w) && t.length > 0 && t.every((x) => best.has(x) || x === "l" || (x.includes(".") && sizes.has(x)));
    if (isDrive || isEngine || (t.length === 1 && /^[a-z]+$/.test(t[0]) && isTrim(t[0], words[i + 1])) || (t.length === 1 && BODY.has(t[0]) && best.has(t[0]))) used.add(i);
  });
  const terms = words.filter((_, i) => !used.has(i)).join(" ");

  const top = scored.filter((s) => s.score === scored[0].score).map((s) => s.car);
  const years = [...new Set(scored.map((s) => s.car.year))].sort((a, b) => a - b);
  const result = (status: Resolution["status"], vehicle: Vehicle | null): Resolution => ({
    status,
    vehicle,
    candidates: scored.filter((s) => s.car.id !== vehicle?.id).slice(0, MAX_CANDIDATES).map((s) => s.car),
    years: year === null ? years : [],
    terms,
  });

  const remembered = garage.map((id) => top.find((c) => c.id === id)).find(Boolean);
  if (remembered) return result("match", remembered);
  if (year === null && years.length > 1) return result("need-year", null);
  if (top.length === 1) return result("match", top[0]);
  // The same car usually exists in both databases. CHARM is the one with part numbers.
  const charm = top.filter((c) => c.db === "charm");
  if (charm.length === 1) return result("match", charm[0]);
  return result("choose", null);
}

function oneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const same = (x: string, y: string) => x === y;
  return (
    same(a.slice(i + 1), b.slice(i + 1)) || same(a.slice(i + 1), b.slice(i)) || same(a.slice(i), b.slice(i + 1)) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && same(a.slice(i + 2), b.slice(i + 2)))
  );
}

export function getVehicle(db: Db, id: number): (Vehicle & VehicleRef) | null {
  const r = db.prepare("SELECT * FROM vehicle WHERE id = ?").get(id) as Record<string, never> | undefined;
  if (!r) return null;
  return {
    id: r.id, db: r.db, make: r.make, year: r.year, model: r.model, engine: r.engine,
    dbMake: r.db_make, uri: r.uri, rootUri: r.root_uri, rootLink: r.root_link,
  };
}

export const vehicleName = (v: Vehicle) => `${v.year} ${v.make} ${v.model} ${v.engine}`.trim();

export function garageList(db: Db): Vehicle[] {
  return db.prepare(`SELECT ${COLUMNS.split(", ").map((c) => `v.${c}`).join(", ")} FROM garage g JOIN vehicle v ON v.id = g.vehicle_id ORDER BY g.last_used DESC`).all() as Vehicle[];
}
export function garageTouch(db: Db, id: number) {
  db.prepare("INSERT INTO garage VALUES (?, ?) ON CONFLICT(vehicle_id) DO UPDATE SET last_used = excluded.last_used").run(id, Date.now());
}
export function garageRemove(db: Db, id: number) {
  db.prepare("DELETE FROM garage WHERE vehicle_id = ?").run(id);
}
