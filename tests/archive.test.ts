import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Archive, type VehicleRef } from "../src/lib/archive/archive";
import { htmlToText, imageKey } from "../src/lib/archive/html";
import { crc32c, MissingBlockError, MtblReader } from "../src/lib/archive/mtbl";
import { linkTarget, renderPage } from "../src/lib/archive/render";
import { openDb } from "../src/lib/db";
import { indexVehicle } from "../src/lib/search/indexer";
import { textSearch } from "../src/lib/search/search";
import { importVehicles } from "../src/lib/vehicles/import";
import { getVehicle } from "../src/lib/vehicles/resolver";
import { writeMtbl } from "./mtbl-writer";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mtbl-"));
let archive: Archive;
beforeAll(() => {
  for (const d of ["charm", "lemon"]) fs.mkdirSync(path.join(dir, d));
  const car = "/Acme%20Truck/1999/Rocket%20V8/";
  writeMtbl(path.join(dir, "charm/pages.mtbl"), {
    [car]: "SPECIAL_" + car,
    [`${car}Repair/`]: "0,1", [`${car}Repair/Widget/`]: "0,2", [`${car}Repair/Widget/Torque/`]: "0,3", [`${car}Other/Torque/Copy/`]: "0,3",
    "/Acme%20Truck/1999/Rocket%20V8%20Turbo/Repair/": "0,9",
    ["SPECIAL_" + car]: "<ul><li><a href='Repair/'>Repair</a></ul>",
    "0,1": "<ul><li><a href='Widget/'>Widget</a></ul>", "0,2": "<ul><li><a href='Torque/'>Torque</a></ul>",
    "0,3": "<b>Widget bolt</b><table><tr><td>Torque</td><td>42 Nm</td></tr></table><img src='/images/A/b/1/'>", "0,9": "wrong car",
  }, 3);
  writeMtbl(path.join(dir, "lemon/pages.mtbl"), {
    root: JSON.stringify({ final: { "": "h0", "known-missing/": "known_missing" }, prefix: { "Repair/": "t1", "Labor/": { key: "t2", otherVariants: ["Rocket GT"] }, "External/": { key: "t3", otherCars: ["Comet"], numOtherCars: 1 }, "Repair%20%28Single%20Page%29/": "t1" } }),
    t1: JSON.stringify({ final: { "Brakes/": "h1" }, prefix: {} }), t2: JSON.stringify({ final: { "Pads/": "h2" }, prefix: {} }), t3: JSON.stringify({ final: { "Pads/": "h3" }, prefix: {} }), h3: "Comet pads 99 Nm",
    links: JSON.stringify({ final: {}, prefix: { ab: { linkTable: "links2", path: "/Acme/2020/Rocket/Repair/" } } }),
    links2: JSON.stringify({ final: { cd: "Brakes/Too/Deep/" }, prefix: {} }),
    h0: "root", h1: "Brake text", h2: "0.6 hours",
  });
});
afterAll(() => { archive?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const charmCar: VehicleRef = { db: "charm", dbMake: "Acme Truck", uri: "/Acme/1999/Rocket%20V8/", rootUri: null, rootLink: null };
const lemonCar: VehicleRef = { db: "lemon", dbMake: "Acme", uri: "/Acme/2020/Rocket/", rootUri: "root", rootLink: "links" };

describe("MtblReader", () => {
  const data = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`key/${String(i * 2).padStart(5, "0")}`, `value ${i}`]));
  const file = path.join(dir, "t.mtbl");
  let offsets: number[];
  beforeAll(() => { offsets = writeMtbl(file, data).blockOffsets; });

  it("uses standard CRC-32C", () => expect(crc32c(Buffer.from("123456789"))).toBe(0xe3069283));
  it("reads every key and rejects absent ones", () => {
    const r = new MtblReader(file, 2);
    expect(r.entries).toBe(1000);
    for (const [k, v] of Object.entries(data)) expect(r.get(k)?.toString()).toBe(v);
    for (const k of ["", "key/00001", "key/01001", "zzz", "key/"]) expect(r.get(k)).toBeNull();
    r.close();
  });
  it("scans a prefix across blocks in order", () => {
    const r = new MtblReader(file);
    const keys = [...r.scan("key/01")].map(([k]) => k);
    expect(keys).toEqual(Object.keys(data).filter((k) => k.startsWith("key/01")));
    expect([...r.scan("nope")]).toEqual([]);
    r.close();
  });
  it("reports blocks that are not downloaded, and still reads the rest", () => {
    const partial = path.join(dir, "partial.mtbl");
    const b = fs.readFileSync(file);
    b.fill(0, offsets[3], offsets[4]);
    b[offsets[6] + 20] ^= 0xff;
    fs.writeFileSync(partial, b);
    const r = new MtblReader(partial);
    expect(() => r.get("key/00240")).toThrow(MissingBlockError);
    expect(() => r.get("key/00480")).toThrow(MissingBlockError);
    expect(r.get("key/00000")?.toString()).toBe("value 0");
    r.close();
  });
});

describe("Archive", () => {
  beforeAll(() => { archive = new Archive(dir); });
  it("lists CHARM pages for one car only", () => {
    const { pages, missing } = archive.listPages(charmCar);
    expect(missing).toBe(0);
    expect(pages).toHaveLength(5);
    expect(pages.some((p) => p.key === "0,9")).toBe(false);
    expect(archive.html("charm", archive.findPage(charmCar, "Repair/Widget/Torque/")!.key)).toContain("42 Nm");
    expect(archive.findPage(charmCar, "Repair/Nope/")).toBeNull();
  });
  it("walks LEMON tables, skipping duplicates and known-missing pages", () => {
    expect(archive.listPages(lemonCar).pages).toEqual([{ path: "", key: "h0" }, { path: "Repair/Brakes/", key: "h1" }, { path: "Labor/Pads/", key: "h2", about: { kind: "variant", names: ["Rocket GT"] } }]);
    expect(archive.findPage(lemonCar, "External/Pads/")?.about).toEqual({ kind: "car", names: ["Comet"] });
    expect(archive.findPage(lemonCar, "Labor/Pads/")?.key).toBe("h2");
  });
  it("resolves LEMON link codes and walks up from links that are too deep", () => {
    expect(linkTarget(archive, lemonCar, "", "hyperlink25(abcd)")).toBe("Repair/Brakes/");
    expect(linkTarget(archive, lemonCar, "", "hyperlink25(zz)")).toBeNull();
  });
  it("never returns another car's pages in search, and labels other variants", async () => {
    const db = openDb(":memory:");
    importVehicles(db, "lemon", [{ make: "Acme", years: ["2020"], model: "Rocket", engine: null, uriPath: lemonCar.uri, rootUriTable: "root", rootLinkTable: "links" }]);
    await indexVehicle(db, archive, getVehicle(db, 1)!);
    expect(textSearch(db, 1, "comet 99")).toEqual([]);
    expect(textSearch(db, 1, "pads hours")[0].note).toBe("About a different variant: Rocket GT");
  });
  it("indexes a car once per unique page and finds it", async () => {
    const db = openDb(":memory:");
    importVehicles(db, "charm", [{ make: "Acme", databaseMake: "Acme Truck", years: ["1999"], model: "Rocket", engine: "V8", uriPath: "/Acme/1999/Rocket%20V8/" }]);
    const v = getVehicle(db, 1)!;
    expect((await indexVehicle(db, archive, v)).indexed).toBe(1);
    expect((await indexVehicle(db, archive, v)).indexed).toBe(1);
    const hits = textSearch(db, 1, "widget torque");
    expect(hits).toHaveLength(1);
    expect(hits[0].body).toContain("Torque | 42 Nm");
    expect(textSearch(db, 2, "widget torque")).toEqual([]);
    expect(textSearch(db, 1, `"' OR * (scope:v1) NEAR`)).toEqual([]);
  });
});

describe("page HTML", () => {
  it("keeps table cells apart and spots link-only pages", () => {
    expect(htmlToText("<table><tr><td>Front</td><td>4351212440</td></tr></table>").text).toBe("Front | 4351212440 |");
    expect(htmlToText("<ul><li><a href='x/'>Brake Pad</a><li><a href='y/'>Rotor</a></ul>").navOnly).toBe(true);
    expect(htmlToText("<img src='/images/a/b/'>").navOnly).toBe(false);
  });
  it("maps image URLs for both databases", () => {
    expect(imageKey("/images/IMP/asian/1/")).toEqual({ db: "charm", key: "/IMP/asian/1/" });
    expect(imageKey("/images25/G1.PNG")).toEqual({ db: "lemon", key: "image_G1.PNG" });
    expect(imageKey("/icons/x.svg")).toBeNull();
  });
  it("removes active content and rewrites links", () => {
    const out = renderPage(archive, { ...charmCar, id: 7 }, "Repair/",
      `<script>x</script><img src="http://evil/x.png"><img src="/images/a/b/" onerror="x"><a href="javascript:x">j</a><a href="Widget/" onclick="x">w</a><a href="../Other/">o</a><svg><script>y</script></svg>`);
    expect(out).not.toMatch(/script|evil|onerror|onclick/);
    expect(out).toContain("/manual?v=7&path=Repair%2FWidget%2F");
    expect(out).toContain("path=Other%2F");
    expect(out).toContain("/api/image?src=%2Fimages%2Fa%2Fb%2F");
  });
});
