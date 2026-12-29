import { archive } from "@/lib/archive/archive";
import { MissingBlockError } from "@/lib/archive/mtbl";
import { renderPage } from "@/lib/archive/render";
import { appDb } from "@/lib/db";
import { getVehicle } from "@/lib/vehicles/resolver";

const CSS = `body{margin:0;padding:24px;font:16px/1.55 Barlow,system-ui,sans-serif;color:#14222c;background:#fff;max-width:1000px}
img{max-width:100%;height:auto}a{color:#1a56b0}table{border-collapse:collapse;margin:12px 0}td,th{border:1px solid #c3ced5;padding:5px 10px;text-align:left}
thead{background:#e6edf1;font-weight:600}li{margin:3px 0}.warning{background:#b92f26;color:#fff;padding:10px 14px}.indent-1{padding-left:1em}.indent-2{padding-left:2em}.indent-3{padding-left:3em}`;

const page = (body: string, status = 200) =>
  new Response(`<!doctype html><meta charset="utf-8"><style>${CSS}</style>${body}`, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
    },
  });

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const v = getVehicle(appDb(), Number(q.get("v")));
  const path = q.get("path") ?? "";
  if (!v) return page("<p>That vehicle is not in your archive.</p>", 404);
  try {
    const found = archive().findPage(v, path);
    const html = found && archive().html(v.db, found.key);
    if (!html) return page("<p>This page is not in the archive. Go up a level to keep browsing.</p>", 404);
    const a = found.about;
    const names = a?.names.length ? `: ${a.names.map((n) => n.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)).join(", ")}` : "";
    const warning = a ? `<p class="warning"><b>This page is about a different ${a.kind}${names}.</b> Check that it applies to yours.</p>` : "";
    return page(warning + renderPage(archive(), v, path, html));
  } catch (e) {
    if (e instanceof MissingBlockError) return page("<p>This page is not downloaded yet. Try again when your archive download finishes.</p>", 503);
    throw e;
  }
}
