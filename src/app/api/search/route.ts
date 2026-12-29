import { archive } from "@/lib/archive/archive";
import { appDb } from "@/lib/db";
import { partsDb, usedOn } from "@/lib/parts/store";
import { normalizeOem } from "@/lib/parts/table";
import { indexVehicle } from "@/lib/search/indexer";
import { textSearch, toHit, wantedKinds } from "@/lib/search/search";
import { garageList, garageTouch, getVehicle, resolveVehicle, type Vehicle } from "@/lib/vehicles/resolver";

/** ?q= question, &v= vehicle id chosen by the user (optional) */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 500);
  const chosen = Number(url.searchParams.get("v")) || null;
  if (!q) return Response.json({ error: "Type a question first." }, { status: 400 });
  try {
    const db = appDb();
    // A bare part number, such as 43512-12440, goes straight to the cars that use it
    const oem = normalizeOem(q);
    if (/^[a-z0-9][a-z0-9 -]+$/i.test(q) && /\d.*\d.*\d.*\d/.test(oem) && oem.length >= 7 && usedOn(db, partsDb(), oem).cars.length)
      return Response.json({ status: "part", oem });
    const garage = garageList(db);
    const r = resolveVehicle(db, q, garage.map((v) => v.id));
    let vehicle: Vehicle | null = r.vehicle;
    let assumed = false;
    if (chosen) {
      const c = getVehicle(db, chosen);
      if (c) vehicle = c;
    } else if (r.status === "none" && garage[0]) {
      vehicle = garage[0];
      assumed = true;
    }
    // Only CHARM has been seen to list part numbers, so offer those versions first when one is asked for.
    if (wantedKinds(r.terms).includes("parts")) r.candidates.sort((a, b) => Number(b.db === "charm") - Number(a.db === "charm"));
    if (!vehicle)
      return Response.json({ status: r.status, vehicle: null, candidates: r.candidates, years: r.years, terms: r.terms, hits: [] });

    const full = getVehicle(db, vehicle.id)!;
    const stats = await indexVehicle(db, archive(), full);
    garageTouch(db, full.id);
    const { id, db: source, make, year, model, engine } = full;
    return Response.json({
      status: "match", assumed,
      vehicle: { id, db: source, make, year, model, engine },
      candidates: [r.vehicle, ...r.candidates].filter((c) => c && c.id !== id),
      years: [], terms: r.terms, missing: stats.missing, indexed: stats.indexed,
      hits: textSearch(db, id, r.terms).slice(0, 20).map(toHit),
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
