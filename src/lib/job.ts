import type { Archive, VehicleRef } from "./archive/archive";
import type { Db } from "./db";
import { matchComponents, pagesOf, partsFor, sideFilter, type FoundPart, type PageInfo } from "./parts/lookup";
import { textSearch } from "./search/search";
import type { Vehicle } from "./vehicles/resolver";

export interface PageLink { id: number; path: string; title: string; note: string }
export interface Job {
  component: string;
  labor: { page: PageLink; header: string[]; rows: string[][] }[];
  procedures: PageLink[];
  /** False when no procedure is filed under this part and the closest pages are used instead */
  exact: boolean;
  torque: { text: string; page: PageLink }[];
  fluids: { name: string; pages: PageLink[] }[];
  parts: FoundPart[];
}

const link = (p: PageInfo): PageLink => ({ id: p.id, path: p.path, title: p.crumbs.slice(-3).join(" / "), note: p.note });

/** Labor pages are plain tables with a header row. */
export function laborTable(body: string): { header: string[]; rows: string[][] } {
  const lines = body.split("\n").filter((l) => l.includes("|")).map((l) => l.split("|").map((c) => c.trim()));
  const header = lines.shift() ?? [];
  while (header.length && !header.at(-1)) header.pop();
  return { header, rows: lines.map((l) => header.map((_, i) => l[i] ?? "")).filter((r) => r.some(Boolean)) };
}

const TORQUE = /\d[\d.,]*(?:\s*[-–]\s*\d[\d.,]*)?\s*(?:N[·.\-\s]?m\b|(?:ft|in)[.\s\-]*lbs?\b|(?:ft|in)[.\s-]*lbf\b|kgf?[·.\-\s]?c?m\b|lb[s.]?[\s-]*(?:ft|in)\b)/i;

/** Lines that state a tightening torque. A bare value takes the line above it as its name. */
export function torqueLines(body: string): string[] {
  const lines = body.split("\n").map((l) => l.replace(/[\s|]+$/, "").trim()).filter(Boolean);
  const out: string[] = [];
  lines.forEach((l, i) => {
    if (!TORQUE.test(l)) return;
    const named = /[a-z]{4,}/i.test(l.replace(new RegExp(TORQUE, "gi"), "").replace(/torque|tighten|specification/gi, ""));
    const name = named ? undefined : lines.slice(Math.max(0, i - 4), i).reverse().find((x) => !TORQUE.test(x));
    out.push((name ? `${name.replace(/[.:]+$/, "")}: ${l}` : l).slice(0, 220));
  });
  return [...new Set(out)];
}

const FLUIDS: [name: string, used: RegExp, page: RegExp][] = [
  ["Engine coolant", /\b(coolant|antifreeze)\b/i, /coolant/i],
  ["Brake fluid", /\bbrake fluid\b|\bbleed\b/i, /brake fluid/i],
  ["Engine oil", /\bengine oil\b/i, /engine oil/i],
  ["Differential oil", /\b(differential|hypoid|gear) (oil|fluid)\b/i, /differential|gear oil/i],
  ["Transmission fluid", /\b(transmission|transaxle) (oil|fluid)\b|\bATF\b/i, /transmission|transaxle|fluid - [am]\/t/i],
  ["Power steering fluid", /\bpower steering fluid\b/i, /power steering/i],
  ["Refrigerant", /\brefrigerant\b/i, /refrigerant/i],
];

export function planJob(app: Db, parts: Db, archive: Archive, v: Vehicle & VehicleRef, terms: string): Job {
  const pages = pagesOf(app, v.id);
  const useful = pages.filter((p) => ["procedure", "labor", "parts"].includes(p.kind));
  // Prefer a part that has a procedure: labor and parts tables use the same names
  const names = matchComponents(useful.filter((p) => p.kind === "procedure").map((p) => p.component), terms);
  const components = names.length ? names : matchComponents(useful.map((p) => p.component), terms);
  const under = (p: PageInfo) => p.crumbs.some((c) => components.includes(c));
  const about = (list: PageInfo[]) => sideFilter(list, terms, (p) => p.crumbs.slice(-2).join(" "));

  const how = pages.filter((p) => p.kind === "procedure" && under(p) && !/Testing and Inspection|Adjustments?$/i.test(p.crumbs.join("/")));
  const order = (p: PageInfo) => (/remov|disassem/i.test(p.crumbs.at(-1)!) ? 0 : /install|assembl/i.test(p.crumbs.at(-1)!) ? 2 : 1);
  let procedures = about(how).sort((a, b) => Number(!!a.note) - Number(!!b.note) || a.crumbs.length - b.crumbs.length || order(a) - order(b)).slice(0, 5);
  procedures.sort((a, b) => order(a) - order(b));
  const exact = procedures.length > 0;
  if (!exact) {
    const hits = new Set(textSearch(app, v.id, `${terms} replacement`).filter((r) => r.kind === "procedure").slice(0, 3).map((r) => r.id));
    procedures = pages.filter((p) => hits.has(p.id));
  }
  const body = app.prepare("SELECT body FROM page WHERE id = ?").pluck();
  const text = (p: PageInfo) => (body.get(p.id) as string) ?? "";

  const specs = about(pages.filter((p) => p.kind === "spec" && under(p))).slice(0, 8);
  const torque = [...procedures, ...specs].flatMap((p) => torqueLines(text(p)).map((t) => ({ text: t, page: link(p) })));
  const steps = procedures.map(text).join("\n");
  const fluidPages = pages.filter((p) => p.kind === "spec" && /capacity|fluid/i.test(p.crumbs.join("/")));
  return {
    component: components[0] ?? "",
    labor: about(pages.filter((p) => p.kind === "labor" && under(p))).slice(0, 4).map((p) => ({ page: link(p), ...laborTable(text(p)) })).filter((l) => l.rows.length),
    procedures: procedures.map(link), exact,
    torque: [...new Map(torque.map((t) => [t.text.toLowerCase().replace(/[^a-z0-9.]/g, ""), t])).values()].slice(0, 20),
    fluids: FLUIDS.filter(([, used]) => used.test(steps)).map(([name, , page]) => ({ name, pages: fluidPages.filter((p) => page.test(p.crumbs.slice(-3).join("/"))).slice(0, 2).map(link) })),
    parts: partsFor(app, parts, archive, v, components.length ? `${components[0].replace("/", " ")} ${/\b(front|rear|left|right|upper|lower)\b/gi.exec(terms)?.[0] ?? ""}` : terms, pages).parts,
  };
}
