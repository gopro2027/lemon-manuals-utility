import { archive } from "@/lib/archive/archive";
import { appDb } from "@/lib/db";
import { codeInfo, codesIn } from "@/lib/dtc";
import { ebayReady } from "@/lib/parts/ebay";
import { pagesOf, partsFor } from "@/lib/parts/lookup";
import { partsDb, scanState } from "@/lib/parts/store";
import { wantedKinds } from "@/lib/search/search";
import { getVehicle } from "@/lib/vehicles/resolver";

/** ?v= vehicle, &terms= question without the car: matching parts and trouble code details */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const terms = (url.searchParams.get("terms") ?? "").slice(0, 500);
  const db = appDb();
  const v = getVehicle(db, Number(url.searchParams.get("v")));
  if (!v) return Response.json({ error: "Unknown vehicle" }, { status: 404 });
  try {
    const pages = pagesOf(db, v.id);
    return Response.json({
      asked: wantedKinds(terms).includes("parts"),
      ...partsFor(db, partsDb(), archive(), v, terms, pages),
      codes: codesIn(terms).slice(0, 4).map((c) => codeInfo(db, v.id, c, pages)),
      index: scanState(db, partsDb()), ebay: ebayReady(),
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
