import type { Archive, VehicleRef } from "../archive/archive";
import { MissingBlockError } from "../archive/mtbl";
import type { Db } from "../db";
import type { Kind } from "../search/indexer";
import { queryWords, SYNONYMS } from "../search/search";
import type { Vehicle } from "../vehicles/resolver";
import { siteLinks, type SiteLink } from "./sites";
import { usedOn, type Usage } from "./store";
import { componentOf, parsePartsTable, type PartRow } from "./table";

export interface PageInfo { id: number; path: string; key: string; kind: Kind; crumbs: string[]; component: string; note: string }

export function pagesOf(db: Db, vehicleId: number): PageInfo[] {
  const rows = db.prepare("SELECT id, path, key, kind, crumbs, note FROM page WHERE vehicle_id = ?").all(vehicleId) as (Omit<PageInfo, "crumbs" | "component"> & { crumbs: string })[];
  return rows.map((r) => {
    const crumbs = r.crumbs.split(" > ");
    return { ...r, crumbs, component: componentOf(crumbs) };
  });
}

/** Words that say what to do or where, not which part. */
const FILLER = new Set(("front rear left right upper lower driver passenger side replace replacement replacing remove removal install installation change changing " +
  "oem price cost buy torque spec specs specification specifications interval labor time hours job how steps procedure kit new used genuine diagram location car same fit fits").split(" "));
const stem = (w: string) => (w.length > 3 ? w.replace(/(ies)$/, "y").replace(/([^s])s$/, "$1") : w);
const words = (s: string) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(stem);

/** Component names that fit the question best, or none if most of the question matches nothing. */
export function matchComponents(names: Iterable<string>, terms: string): string[] {
  const want = queryWords(terms).filter((w) => !FILLER.has(w)).flatMap((w) => w.split(/[.-]/)).map(stem);
  if (!want.length) return [];
  const same = (w: string) => new Set([w, ...(SYNONYMS[w] ?? SYNONYMS[`${w}s`] ?? []).map(stem)]);
  const groups = want.map(same);
  const scored = [...new Set(names)].map((name) => {
    const have = words(name);
    const hit = groups.filter((g) => have.some((h) => g.has(h))).length;
    const used = have.filter((h) => groups.some((g) => g.has(h))).length;
    // "starter" means the Starter Motor rather than the Starter Solenoid
    const whole = have.every((h) => groups.some((g) => g.has(h)) || /^(motor|assembly|unit)$/.test(h));
    return { name, hit, score: hit / groups.length + 0.5 * (used / (have.length || 1)) + (whole ? 0.1 : 0) };
  });
  const most = Math.max(...scored.map((s) => s.hit), 0);
  if (most / groups.length < 0.6) return [];
  const full = scored.filter((s) => s.hit === most).sort((a, b) => b.score - a.score);
  return full.filter((s) => s.score >= full[0].score - 0.01).slice(0, 4).map((s) => s.name);
}

/** Drops entries that are clearly for the other end or side of the car. */
export function sideFilter<T>(items: T[], terms: string, text: (t: T) => string): T[] {
  let out = items;
  for (const [a, b] of [["front", "rear"], ["rear", "front"], ["left", "right"], ["right", "left"], ["upper", "lower"], ["lower", "upper"]]) {
    if (!new RegExp(`\\b${a}\\b`, "i").test(terms) || new RegExp(`\\b${b}\\b`, "i").test(terms)) continue;
    const kept = out.filter((t) => new RegExp(`\\b${a}\\b`, "i").test(text(t)) || !new RegExp(`\\b${b}\\b`, "i").test(text(t)));
    if (kept.length) out = kept;
  }
  return out;
}

export interface FoundPart extends PartRow {
  component: string;
  path: string;
  links: SiteLink[];
  /** Other models that list the identical number */
  others: (Omit<Usage, "vehicleIds"> & { versions: number })[];
  otherCount: number;
}

const MAX_PARTS = 24;

export function partsFor(app: Db, parts: Db, archive: Archive, v: Vehicle & VehicleRef, terms: string, pages = pagesOf(app, v.id)): { components: string[]; parts: FoundPart[] } {
  const tables = pages.filter((p) => p.kind === "parts");
  const components = matchComponents(tables.map((p) => p.component), terms);
  const found: (PartRow & { component: string; path: string })[] = [];
  for (const p of tables.filter((t) => components.includes(t.component))) {
    try {
      for (const r of parsePartsTable(archive.html(v.db, p.key) ?? "")) found.push({ ...r, component: p.component, path: p.path });
    } catch (e) {
      if (!(e instanceof MissingBlockError)) throw e;
    }
  }
  const seen = new Map<string, (typeof found)[number]>();
  for (const f of sideFilter(found, terms, (r) => r.detail)) {
    const same = seen.get(f.oem);
    if (!same) seen.set(f.oem, { ...f });
    else if (f.detail && !same.detail.split("; ").includes(f.detail)) same.detail = [same.detail, f.detail].filter(Boolean).join("; ");
  }
  return {
    components,
    parts: [...seen.values()].slice(0, MAX_PARTS).map((f) => {
      const others = usedOn(app, parts, f.oem).cars.filter((c) => c.make !== v.make || c.model !== v.model);
      return {
        ...f, links: siteLinks(f.oem, v.make), otherCount: others.length,
        others: others.slice(0, 12).map(({ vehicleIds, ...c }) => ({ ...c, labels: c.labels.slice(0, 3), versions: vehicleIds.length })),
      };
    }),
  };
}
