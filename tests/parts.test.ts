import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Archive } from "../src/lib/archive/archive";
import { openDb, type Db } from "../src/lib/db";
import { openPartsDb, scanParts, usedOn } from "../src/lib/parts/store";
import { componentOf, parsePartsTable } from "../src/lib/parts/table";
import { writeMtbl } from "./mtbl-writer";

const head = "<table class='data-table parts-table'><thead><tr><td>Part</td><td>Manufacturer</td><td>OEM Part #</td><td>Price</td><td>Notes</td></tr></thead>";
const row = (...c: string[]) => `<tr>${c.map((x) => `<td>${x}</td>`).join("")}</tr>`;

describe("parsePartsTable", () => {
  it("keeps the headings directly above a part and drops older ones", () => {
    const t = parsePartsTable(`${head}<tr><td>Front</td><tr><td>325 &amp; 330i</td>${row("Upper", "ACM", "11-22 33", "4.20", "")}${row("Lower", "ACM", "112244", "5", "x")}<tr><td>330xi</td>${row("Upper", "ACM", "112255", "7", "")}</table>`);
    expect(t.map((r) => [r.detail, r.oem])).toEqual([["Front, 325 & 330i, Upper", "112233"], ["Front, 325 & 330i, Lower", "112244"], ["330xi, Upper", "112255"]]);
    expect(t[1].notes).toBe("x");
  });
  it("treats Rear after Front as a sibling", () => {
    const t = parsePartsTable(`${head}<tr><td>Pads</td><tr><td>Coupe</td><tr><td>Front</td>${row("Without GTS", "ACM", "1001", "", "")}${row("Sedan, Wagon", "ACM", "1002", "", "")}${row("Rear", "ACM", "1003", "", "")}</table>`);
    expect(t.map((r) => r.detail)).toEqual(["Pads, Coupe, Front, Without GTS", "Pads, Sedan, Wagon", "Pads, Coupe, Rear"]);
  });
  it("reads extra parts that have no row or label of their own", () => {
    const t = parsePartsTable(`${head}${row("4 Speed", "ACM", "900001", "1", "")}<td>ACM</td><td>900002</td><td>2</td><td>By thickness</td></tr></table>`);
    expect(t.map((r) => [r.detail, r.oem, r.notes])).toEqual([["4 Speed", "900001", ""], ["4 Speed", "900002", "By thickness"]]);
  });
  it("ignores pages without a parts table", () => expect(parsePartsTable("<table><tr><td>a</td></tr></table>")).toEqual([]));
  it("names the component", () => expect(componentOf(["Brakes", "Brake Rotor/Disc", "Service and Repair", "Removal"])).toBe("Brake Rotor/Disc"));
});

describe("same part on other cars", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "parts-"));
  let app: Db, parts: Db, archive: Archive;
  beforeAll(() => {
    fs.mkdirSync(path.join(dir, "charm"));
    const at = "Parts%20and%20Labor/Brakes/Brake%20Rotor/Parts%20Information/";
    writeMtbl(path.join(dir, "charm/pages.mtbl"), {
      [`/Acme/1989/Rocket%204WD/${at}`]: "0,1", [`/Acme/1989/Rocket/${at}`]: "0,2", [`/Acme/1990/Rocket/${at}`]: "0,2", [`/Acme/1990/Comet/${at}`]: "0,3",
      [`/Acme/1990/Comet/Repair/Brakes/`]: "0,4",
      "0,1": `${head}${row("Front", "ACM", "435-1", "1", "")}</table>`.replace("435-1", "4351-1"), "0,2": `${head}${row("Front", "ACM", "43511", "1", "")}</table>`,
      "0,3": `${head}${row("Front", "ACM", "99999", "1", "")}</table>`, "0,4": "text",
    });
    app = openDb(":memory:");
    parts = openPartsDb(":memory:");
    archive = new Archive(dir);
    const add = app.prepare("INSERT INTO vehicle(db, make, year, model, engine, uri, db_make) VALUES ('charm','Acme',?,?,'',?,'Acme')");
    for (const [y, m] of [[1989, "Rocket 4WD"], [1989, "Rocket"], [1990, "Rocket"], [1990, "Comet"]] as const) add.run(y, m, `/Acme/${y}/${encodeURIComponent(m)}/`);
  });
  afterAll(() => { archive.close(); app.close(); parts.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  it("lists every model with the identical number, most common first, and nothing else", async () => {
    const p = await scanParts(app, parts, archive, () => {}, undefined, 3);
    expect(p).toMatchObject({ done: 4, total: 4, missing: 0 });
    const { makers, cars } = usedOn(app, parts, "4351-1");
    expect(makers).toEqual(["ACM"]);
    expect(cars.map((c) => [c.model, c.years])).toEqual([["Rocket", [1989, 1990]], ["Rocket 4WD", [1989]]]);
    expect(cars[0].labels).toEqual(["Brake Rotor: Front"]);
    expect(usedOn(app, parts, "nope").cars).toEqual([]);
  });
  it("does nothing on a second run", async () => {
    let calls = 0;
    await scanParts(app, parts, archive, () => calls++);
    expect(calls).toBe(0);
  });
});
