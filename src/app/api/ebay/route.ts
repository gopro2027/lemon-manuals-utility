import { ebayReady, ebaySearch } from "@/lib/parts/ebay";
import { normalizeOem } from "@/lib/parts/table";

export async function GET(request: Request) {
  const oem = normalizeOem((new URL(request.url).searchParams.get("n") ?? "").slice(0, 40));
  if (oem.length < 4) return Response.json({ error: "Enter a full part number." }, { status: 400 });
  if (!ebayReady()) return Response.json({ error: "Add EBAY_CLIENT_ID and EBAY_CLIENT_SECRET to .env.local to see listings here." }, { status: 400 });
  try {
    return Response.json({ items: await ebaySearch(oem) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
