import { codesIn } from "./codes";
import type { Db } from "./db";
import { pagesOf, type PageInfo } from "./parts/lookup";

export { codesIn };

export interface CodeInfo {
  code: string;
  /** Test pages filed under this code */
  tests: { path: string; title: string }[];
  bulletins: { path: string; title: string }[];
  /** Components that have a parts page and are named in the code's test pages, most mentioned first */
  parts: { name: string; mentions: number }[];
}

const singular = (s: string) => s.toLowerCase().replace(/s\b/g, "");

export function codeInfo(db: Db, vehicleId: number, code: string, pages: PageInfo[] = pagesOf(db, vehicleId)): CodeInfo {
  const has = new RegExp(`\\b${code}\\b`, "i");
  const tests = pages.filter((p) => p.kind !== "bulletin" && p.crumbs.slice(-3).some((c) => has.test(c)));
  const mention = new Set(db.prepare("SELECT rowid FROM page_fts WHERE page_fts MATCH ?").pluck().all(`scope:"v${vehicleId}" AND {crumbs body}:"${code}"`) as number[]);
  const bulletins = pages.filter((p) => p.kind === "bulletin" && mention.has(p.id));
  const text = singular((db.prepare("SELECT body FROM page WHERE id IN (SELECT value FROM json_each(?))").pluck().all(JSON.stringify(tests.map((t) => t.id))) as string[]).join("\n"));
  const parts = new Map<string, number>();
  for (const name of new Set(pages.filter((p) => p.kind === "parts").map((p) => p.component))) {
    if (/^ignition switch$/i.test(name)) continue; // every test says to turn it on
    // "Brake Rotor/Disc" is also written "Brake Rotor". Single words such as "Wheel" or "Engine" match far too much.
    const forms = [name, ...name.split("/")].map((f) => singular(f.trim())).filter((f) => /\w+ \w+/.test(f));
    const mentions = Math.max(0, ...forms.map((f) => text.split(f).length - 1));
    if (mentions) parts.set(name, mentions);
  }
  const link = (p: PageInfo) => ({ path: p.path, title: p.crumbs.slice(-2).join(" / ") });
  return {
    code, tests: tests.slice(0, 8).map(link),
    bulletins: [...new Map(bulletins.map((p) => [p.crumbs.at(-1), link(p)])).values()].slice(0, 8),
    parts: [...parts].map(([name, mentions]) => ({ name, mentions })).sort((a, b) => b.mentions - a.mentions).slice(0, 8),
  };
}
