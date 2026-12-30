import { parse, type HTMLElement } from "node-html-parser";

const BLOCK = new Set(["BR", "P", "DIV", "LI", "UL", "OL", "TR", "TABLE", "H1", "H2", "H3", "H4", "H5", "H6", "THEAD", "TBODY"]);

/** Plain text for search and for the LLM. Table cells are separated with " | ". */
export function htmlToText(html: string): { text: string; images: string[]; navOnly: boolean } {
  const root = parse(html);
  for (const el of root.querySelectorAll("style, script, button")) el.remove();
  const images = root
    .querySelectorAll("img")
    .map((i) => i.getAttribute("src") ?? "")
    .filter((s) => imageKey(s) !== null);

  let out = "";
  let linkText = 0;
  const walk = (el: HTMLElement, inLink: boolean) => {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) {
        const t = n.text.replace(/\s+/g, " ");
        if (inLink) linkText += t.trim().length;
        out += t;
      } else if (n.nodeType === 1) {
        const e = n as HTMLElement;
        const tag = e.tagName ?? "";
        if (BLOCK.has(tag)) out += "\n";
        walk(e, inLink || tag === "A");
        if (tag === "TD" || tag === "TH") out += " | ";
        else if (BLOCK.has(tag)) out += "\n";
      }
    }
  };
  walk(root, false);
  const text = out.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const size = text.replace(/\s+/g, "").length;
  return { text, images, navOnly: images.length === 0 && size > 0 && linkText >= size * 0.6 };
}

/** Image database + key for an <img src> in the archive, or null if it is not an archive image. */
export function imageKey(src: string): { db: "lemon" | "charm"; key: string } | null {
  let m = /^\/images25\/([^/]+)\/?$/.exec(src);
  if (m) return { db: "lemon", key: `image_${m[1]}` };
  m = /^\/images\/(.+?)\/?$/.exec(src);
  return m ? { db: "charm", key: `/${m[1]}/` } : null;
}

export function imageType(b: Uint8Array): string | null {
  const s = Buffer.from(b.subarray(0, 12)).toString("latin1");
  if (s.startsWith("\x89PNG")) return "image/png";
  if (s.startsWith("\xff\xd8")) return "image/jpeg";
  if (s.startsWith("GIF8")) return "image/gif";
  if (s.startsWith("RIFF") && s.slice(8) === "WEBP") return "image/webp";
  if (s.startsWith("BM")) return "image/bmp";
  return null;
}
