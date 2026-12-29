import { archive } from "@/lib/archive/archive";
import { appDb } from "@/lib/db";
import { planJob } from "@/lib/job";
import { ebayReady } from "@/lib/parts/ebay";
import { partsDb, scanState } from "@/lib/parts/store";
import { indexVehicle } from "@/lib/search/indexer";
import { getVehicle } from "@/lib/vehicles/resolver";

/** ?v= vehicle, &job= what to do, for example "front brake pads" */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const job = (url.searchParams.get("job") ?? "").trim().slice(0, 300);
  const db = appDb();
  const v = getVehicle(db, Number(url.searchParams.get("v")));
  if (!v || !job) return Response.json({ error: "Choose a car and a job first." }, { status: 400 });
  try {
    await indexVehicle(db, archive(), v);
    const { id, db: source, make, year, model, engine } = v;
    return Response.json({ vehicle: { id, db: source, make, year, model, engine }, ...planJob(db, partsDb(), archive(), v, job), index: scanState(db, partsDb()), ebay: ebayReady() });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
