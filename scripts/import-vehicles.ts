import fs from "node:fs";
import path from "node:path";
import { config } from "../src/lib/config";
import { appDb } from "../src/lib/db";
import { importVehicles } from "../src/lib/vehicles/import";

if (!config.archiveDir) {
  console.error("Set ARCHIVE_DIR in .env.local first (see .env.example).");
  process.exit(1);
}
let found = 0;
for (const name of ["charm", "lemon"] as const) {
  const file = path.join(config.archiveDir, name, "index.json");
  if (!fs.existsSync(file)) {
    console.log(`${name}: no index.json, skipped`);
    continue;
  }
  console.log(`${name}: reading the vehicle list, up to two minutes on a hard drive`);
  const t = performance.now();
  const n = importVehicles(appDb(), name, JSON.parse(fs.readFileSync(file, "utf8")).vehicles);
  found++;
  console.log(`${name}: ${n} vehicles in ${((performance.now() - t) / 1000).toFixed(1)} s`);
}
if (!found) process.exit(1);
