import { archive } from "../src/lib/archive/archive";
import { appDb } from "../src/lib/db";
import { indexVehicle } from "../src/lib/search/indexer";
import { textSearch } from "../src/lib/search/search";
import { getVehicle, resolveVehicle, vehicleName } from "../src/lib/vehicles/resolver";
async function main() {
for (const q of process.argv.slice(2)) {
  const r = resolveVehicle(appDb(), q);
  console.log(`\n### ${q} => ${r.status} ${r.vehicle ? vehicleName(r.vehicle) : ""} "${r.terms}"`);
  if (!r.vehicle) continue;
  const v = getVehicle(appDb(), r.vehicle.id)!;
  console.log(await indexVehicle(appDb(), archive(), v));
  const t = performance.now();
  const hits = textSearch(appDb(), v.id, r.terms);
  console.log(`search ${Math.round(performance.now() - t)} ms, ${hits.length} hits`);
  for (const h of hits.slice(0, 5)) console.log(`  ${h.score.toFixed(2)} [${h.kind}] ${h.crumbs.slice(-130)} img=${JSON.parse(h.images).length}\n       ${h.snippet.replace(/[\x02\x03]/g, "").replace(/\s+/g, " ").slice(0, 170)}`);
}
}
main().then(() => process.exit(0));
