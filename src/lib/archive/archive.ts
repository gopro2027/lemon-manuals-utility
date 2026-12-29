import path from "node:path";
import { config } from "../config";
import { imageKey } from "./html";
import { MissingBlockError, MtblReader } from "./mtbl";

export type DbName = "lemon" | "charm";

export interface VehicleRef {
  db: DbName;
  /** Make name used inside the CHARM database, which can differ from the display name */
  dbMake: string;
  uri: string;
  rootUri: string | null;
  rootLink: string | null;
}

export interface PageRef {
  /** URL-encoded path below the vehicle */
  path: string;
  /** Content key. Vehicles that share a page share its key. */
  key: string;
  /** Set when the page describes something other than the selected vehicle */
  about?: About;
}
export interface About {
  kind: "car" | "variant";
  names: string[];
}

type Branch = string | { key: string; otherVariants?: string[]; otherCars?: string[]; numOtherCars?: number };
type UriTable = { final: Record<string, string>; prefix: Record<string, Branch> };
const aboutOf = (b: Branch): About | undefined =>
  typeof b === "string" ? undefined
  : b.otherCars ? { kind: "car", names: b.otherCars }
  : b.otherVariants ? { kind: "variant", names: b.otherVariants }
  : undefined;
type LinkTable = { final: Record<string, string>; prefix: Record<string, { linkTable: string; path: string }> };
const MAX_DEPTH = 10;

export class Archive {
  private readers = new Map<string, MtblReader>();
  /** Files that could not be opened yet. Opening is slow, so a partial download is retried once a minute. */
  private failed = new Map<string, { until: number; error: MissingBlockError }>();
  constructor(private dir: string) {}

  private reader(db: DbName, file: "pages" | "images"): MtblReader {
    const id = `${db}/${file}`;
    let r = this.readers.get(id);
    if (!r) {
      const bad = this.failed.get(id);
      if (bad && bad.until > Date.now()) throw bad.error;
      try {
        r = new MtblReader(path.join(/* turbopackIgnore: true */ this.dir, db, `${file}.mtbl`), file === "images" ? 4 : 512);
      } catch (e) {
        if (e instanceof MissingBlockError) this.failed.set(id, { until: Date.now() + 60_000, error: e });
        if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new Error(`${id}.mtbl was not found in your manuals folder. Download it, or check ARCHIVE_DIR in .env.local.`);
        throw e;
      }
      this.readers.set(id, r);
    }
    return r;
  }

  close() {
    for (const r of this.readers.values()) r.close();
    this.readers.clear();
  }

  private charmPrefix(v: VehicleRef): string {
    const parts = v.uri.split("/");
    parts[1] = encodeUri(v.dbMake);
    return parts.join("/");
  }

  private json<T>(key: string): T | null {
    const raw = this.reader("lemon", "pages").get(key);
    return raw && (JSON.parse(raw.toString()) as T);
  }

  /** Every page of a vehicle, without pages about other cars that it merely links to. `missing` counts sections that are not downloaded yet. */
  listPages(v: VehicleRef): { pages: PageRef[]; missing: number } {
    const pages: PageRef[] = [];
    let missing = 0;
    if (v.db === "charm") {
      const prefix = this.charmPrefix(v);
      try {
        for (const [k, val] of this.reader("charm", "pages").scan(prefix))
          pages.push({ path: k.slice(prefix.length), key: val.toString() });
      } catch (e) {
        if (!(e instanceof MissingBlockError)) throw e;
        missing++;
      }
      return { pages, missing };
    }
    const walk = (key: string, at: string, depth: number, about?: About) => {
      if (depth > MAX_DEPTH) return;
      try {
        const t = this.json<UriTable>(key);
        if (!t) return void missing++;
        for (const [p, k] of Object.entries(t.final)) pages.push({ path: at + p, key: k, ...(about && { about }) });
        for (const [p, next] of Object.entries(t.prefix)) {
          // The same tree is also exposed as one giant page; indexing it twice would only add noise.
          if (p.includes("Single%20Page")) continue;
          const other = aboutOf(next) ?? about;
          if (other?.kind === "car") continue;
          walk(typeof next === "string" ? next : next.key, at + p, depth + 1, other);
        }
      } catch (e) {
        if (!(e instanceof MissingBlockError)) throw e;
        missing++;
      }
    };
    if (v.rootUri) walk(v.rootUri, "", 0);
    return { pages: pages.filter((p) => p.key !== "known_missing"), missing };
  }

  /** Only the "Parts Information" pages of a CHARM vehicle, without reading the rest of its manual. */
  listParts(v: VehicleRef): { pages: PageRef[]; missing: number } {
    const prefix = this.charmPrefix(v);
    const pages: PageRef[] = [];
    try {
      for (const [k, val] of this.reader("charm", "pages").scan(`${prefix}Parts%20and%20Labor/`))
        if (k.endsWith("/Parts%20Information/")) pages.push({ path: k.slice(prefix.length), key: val.toString() });
    } catch (e) {
      if (!(e instanceof MissingBlockError)) throw e;
      return { pages, missing: 1 };
    }
    return { pages, missing: 0 };
  }

  findPage(v: VehicleRef, pagePath: string): PageRef | null {
    if (v.db === "charm") {
      const key = this.reader("charm", "pages").get(this.charmPrefix(v) + pagePath)?.toString();
      return key ? { path: pagePath, key } : null;
    }
    let table = v.rootUri;
    let rest = pagePath;
    let about: About | undefined;
    for (let d = 0; table && d <= MAX_DEPTH; d++) {
      const t: UriTable | null = this.json<UriTable>(table);
      if (!t) return null;
      if (Object.hasOwn(t.final, rest)) return { path: pagePath, key: t.final[rest], ...(about && { about }) };
      const hit = Object.entries(t.prefix).find(([p]) => rest.startsWith(p));
      if (!hit) return null;
      rest = rest.slice(hit[0].length);
      about = aboutOf(hit[1]) ?? about;
      table = typeof hit[1] === "string" ? hit[1] : hit[1].key;
    }
    return null;
  }

  html(db: DbName, key: string): string | null {
    return this.reader(db, "pages").get(key)?.toString() ?? null;
  }

  /** LEMON pages link with opaque codes, e.g. hyperlink25(abc). Returns the site path, or null. */
  resolveLinkCode(v: VehicleRef, code: string): string | null {
    let table = v.rootLink;
    let rest = code;
    let out = "";
    for (let d = 0; table && d <= MAX_DEPTH; d++) {
      const t: LinkTable | null = this.json<LinkTable>(table);
      if (!t) return null;
      if (Object.hasOwn(t.final, rest)) return out + t.final[rest];
      const hit = Object.entries(t.prefix).find(([p]) => rest.startsWith(p));
      if (!hit) return null;
      out += hit[1].path;
      rest = rest.slice(hit[0].length);
      table = hit[1].linkTable;
    }
    return null;
  }

  image(src: string): Buffer | null {
    const k = imageKey(src);
    return k && this.reader(k.db, "images").get(k.key);
  }
}

/** Percent-encoding used by the archive: everything except unreserved characters. */
export function encodeUri(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function decodePath(p: string): string[] {
  return p.split("/").filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
}

const g = globalThis as unknown as { __archive?: Archive };
export function archive(): Archive {
  if (!config.archiveDir) throw new Error("ARCHIVE_DIR is not set. Copy .env.example to .env.local and set it.");
  return (g.__archive ??= new Archive(config.archiveDir));
}
