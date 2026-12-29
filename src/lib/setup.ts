import fs from "node:fs";
import path from "node:path";

/** The folder holding lemon/ and charm/, searching a few levels down because torrents add wrapper folders. */
export function findArchive(dir: string, depth = 3): string | null {
  const has = (d: string) => ["lemon", "charm"].some((n) => fs.existsSync(path.join(d, n, "index.json")));
  if (has(dir)) return dir;
  if (depth === 0) return null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith(".") || e.name === "node_modules") continue;
    const hit = findArchive(path.join(dir, e.name), depth - 1);
    if (hit) return hit;
  }
  return null;
}

/** Sets values in an .env file and leaves every other line alone. */
export function setEnv(text: string, values: Record<string, string>): string {
  let out = text;
  for (const [k, v] of Object.entries(values)) {
    const line = `${k}=${/[\s#"']/.test(v) ? JSON.stringify(v) : v}`;
    const re = new RegExp(`^${k}=.*$`, "m");
    out = re.test(out) ? out.replace(re, () => line) : `${out}${out && !out.endsWith("\n") ? "\n" : ""}${line}\n`;
  }
  return out;
}

/** Chat model for a graphics card, by memory in MB. */
export const modelFor = (vram: number | null): string => (vram !== null && vram >= 5500 ? "qwen3.5:4b" : "qwen3.5:2b");
