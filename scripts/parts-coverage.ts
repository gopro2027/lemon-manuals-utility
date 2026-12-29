/** Phase 0 measurement: how many cars list OEM part numbers, and how long a full parts scan would take. */
import { archive } from "../src/lib/archive/archive";
import { appDb } from "../src/lib/db";
import { getVehicle } from "../src/lib/vehicles/resolver";
const db = appDb();
const stats: Record<string, { cars: number; withParts: number; partPages: number; missing: number }> = {};
const t = performance.now();
const keys = new Set<string>();
let entries = 0, refs = 0, cars = 0;
const ids = db.prepare("SELECT id FROM (SELECT id, year, row_number() OVER (PARTITION BY year ORDER BY (id * 7919) % 10007) n FROM vehicle WHERE db='charm') WHERE n <= 3 AND year >= ?").pluck().all(Number(process.argv[2]) || 0) as number[];
for (const id of ids) {
  if (performance.now() - t > 40000) break;
  const v = getVehicle(db, id)!;
  const { pages, missing } = archive().listPages(v);
  const parts = pages.filter((p) => p.path.endsWith("Parts%20Information/"));
  entries += pages.length; refs += parts.length; cars++;
  parts.forEach((p) => keys.add(p.key));
  const s = (stats[`${Math.floor(v.year / 5) * 5}s`] ??= { cars: 0, withParts: 0, partPages: 0, missing: 0 });
  s.cars++; s.partPages += parts.length; s.missing += missing; if (parts.length > 20) s.withParts++;
}
const listMs = performance.now() - t;
console.table(stats);
const t2 = performance.now();
let read = 0, oem = 0, bad = 0;
for (const k of [...keys].sort()) {
  if (performance.now() - t2 > 15000) break;
  try { const h = archive().html("charm", k); read++; if (h && /<td>[A-Z]{2,4}<\/td><td>[A-Z0-9-]{5,}<\/td>/.test(h)) oem++; } catch { bad++; }
}
console.log({ cars, entries, listMs: Math.round(listMs), partRefs: refs, uniquePartPages: keys.size, read, oem, bad, readMs: Math.round(performance.now() - t2) });
process.exit(0);
