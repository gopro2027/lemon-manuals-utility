/** Builds the part number index (npm run index-parts). Takes an hour or two; stop with Ctrl+C and run again to continue. */
import { archive } from "../src/lib/archive/archive";
import { appDb } from "../src/lib/db";
import { partsDb, scanParts } from "../src/lib/parts/store";

const stop = new AbortController();
process.on("SIGINT", () => stop.abort());
const limit = Number(process.argv[2]) || Infinity; // minutes
const t = performance.now();
let first: { done: number; at: number } | null = null;
scanParts(appDb(), partsDb(), archive(), (p) => {
  const min = (performance.now() - t) / 60000;
  first ??= { done: p.done, at: min };
  const left = p.done > first.done ? `, about ${Math.ceil(((p.total - p.done) * (min - first.at)) / (p.done - first.done))} min left` : "";
  console.log(`${p.done} of ${p.total} cars, ${p.parts} part numbers, ${p.missing} cars with pages not downloaded${left}`);
  if (min > limit) stop.abort();
}, stop.signal).then((p) => {
  console.log(p.done >= p.total ? "Done." : "Stopped. Run again to continue.");
  process.exit(0);
}, (e) => { console.error(e); process.exit(1); });
