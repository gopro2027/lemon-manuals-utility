import { parse } from "node-html-parser";
import { encodeUri, type Archive, type VehicleRef } from "./archive";
import { imageKey } from "./html";

const TAGS = new Set(("a b i u em strong br p div span ul ol li table thead tbody tfoot tr td th h1 h2 h3 h4 h5 h6 img sub sup hr pre font center dl dt dd").split(" "));
const ATTRS = new Set(["class", "colspan", "rowspan", "align", "alt", "id", "name"]);

export const manualUrl = (vehicleId: number, path: string) => `/manual?v=${vehicleId}&path=${encodeURIComponent(path)}`;

function resolvePath(base: string, href: string): string {
  const parts = base.split("/").filter(Boolean);
  for (const s of href.split("/")) {
    if (s === "..") parts.pop();
    else if (s && s !== ".") parts.push(s);
  }
  return parts.length ? `${parts.join("/")}/` : "";
}

/** Maps a link inside an archive page to a path below the vehicle, or null if it leaves the vehicle. */
export function linkTarget(archive: Archive, v: VehicleRef, base: string, href: string): string | null {
  const code = /hyperlink25\(([^)]*)\)/.exec(href);
  let link = code ? (archive.resolveLinkCode(v, code[1]) ?? "") : href.split("#")[0];
  if (!link || /^[a-z][a-z0-9+.-]*:/i.test(link)) return null;
  const strict = !link.startsWith("/hyperlink/") && !code;
  link = link.replace(/^\/hyperlink(?=\/)/, "");
  let path: string;
  if (link.startsWith("/")) {
    const parts = link.split("/").filter(Boolean).map((s) => { try { return encodeUri(decodeURIComponent(s)); } catch { return s; } });
    const own = v.uri.split("/").filter(Boolean);
    if (parts[1] !== own[1] || parts[2] !== own[2]) return null;
    path = parts.length > 3 ? `${parts.slice(3).join("/")}/` : "";
  } else path = resolvePath(base, link);
  if (strict) return path;
  // Cross-references often point slightly too deep, so walk up to the nearest page that exists.
  for (let p = path; p; p = p.split("/").slice(0, -2).concat("").join("/")) if (archive.findPage(v, p)) return p;
  return null;
}

/** Archive HTML is third-party content: keep an allow-list of tags and attributes and rewrite every URL. */
export function renderPage(archive: Archive, v: VehicleRef & { id: number }, path: string, html: string): string {
  const root = parse(html);
  for (const el of root.querySelectorAll("*")) {
    const tag = el.tagName.toLowerCase();
    if (/^(script|style|iframe|object|embed|link|meta|base|form|button|svg|math|template)$/.test(tag)) { el.remove(); continue; }
    if (!TAGS.has(tag)) { el.replaceWith(...el.childNodes); continue; }
    const href = el.getAttribute("href");
    const src = el.getAttribute("src");
    for (const a of Object.keys(el.attributes)) if (!ATTRS.has(a.toLowerCase())) el.removeAttribute(a);
    if (tag === "a" && href?.startsWith("/bundle/")) { el.closest("li")?.remove(); el.remove(); continue; } // zip downloads need the original server
    if (tag === "a" && href) {
      const to = linkTarget(archive, v, path, href);
      if (to !== null) { el.setAttribute("href", manualUrl(v.id, to)); el.setAttribute("target", "_top"); }
    }
    if (tag === "img") {
      if (src && imageKey(src)) { el.setAttribute("src", `/api/image?src=${encodeURIComponent(src)}`); el.setAttribute("loading", "lazy"); }
      else el.remove();
    }
  }
  return root.toString();
}
