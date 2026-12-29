import { appDb } from "@/lib/db";
import { ebayReady } from "@/lib/parts/ebay";
import { siteLinks } from "@/lib/parts/sites";
import { partsDb, scanState, usedOn } from "@/lib/parts/store";
import { normalizeOem } from "@/lib/parts/table";

/** ?n= part number: every car whose manual lists it */
export async function GET(request: Request) {
  const oem = normalizeOem((new URL(request.url).searchParams.get("n") ?? "").slice(0, 40));
  if (oem.length < 4) return Response.json({ error: "Enter a full part number." }, { status: 400 });
  const db = appDb();
  const { cars } = usedOn(db, partsDb(), oem);
  return Response.json({
    oem, links: siteLinks(oem, cars[0]?.make), index: scanState(db, partsDb()), ebay: ebayReady(),
    cars: cars.map(({ vehicleIds, ...c }) => ({ ...c, versions: vehicleIds.length })),
  });
}
