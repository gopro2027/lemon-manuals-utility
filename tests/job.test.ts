import { describe, expect, it } from "vitest";
import { codesIn } from "../src/lib/codes";
import { laborTable, torqueLines } from "../src/lib/job";
import { matchComponents, sideFilter } from "../src/lib/parts/lookup";
import { siteLinks } from "../src/lib/parts/sites";
import { buildPrompt } from "../src/lib/search/answer";

describe("matchComponents", () => {
  const names = ["Brake Pad", "Brake Rotor/Disc", "Starter Motor", "Starter Solenoid", "Water Pump", "Fuel Pump", "Alternator"];
  it.each([
    ["front brake rotor part number", ["Brake Rotor/Disc"]], ["how do I replace the front brake pads", ["Brake Pad"]], ["starter", ["Starter Motor"]],
    ["starter solenoid", ["Starter Solenoid"]], ["water pump gasket", ["Water Pump"]], ["what does P0301 mean", []], ["paint color", []],
  ])("%s", (q, want) => expect(matchComponents(names, q)).toEqual(want));
});
it("drops the other end of the car only when something is left", () => {
  expect(sideFilter(["Front", "Rear", "Sedan"], "front pads", (x) => x)).toEqual(["Front", "Sedan"]);
  expect(sideFilter(["Rear"], "front pads", (x) => x)).toEqual(["Rear"]);
});
it("reads labor tables", () => {
  expect(laborTable("| Standard Hours | Skill Level | Notes |\n\nReplace | 3.2 | B | |")).toEqual({ header: ["", "Standard Hours", "Skill Level", "Notes"], rows: [["Replace", "3.2", "B", ""]] });
});
it("names bare torque values after the step above them", () => {
  expect(torqueLines("Install the two bolts.\nTorque: 24.5 Nm (18 ft lb)\nTorque: 9 N.m\nCheck the fluid level.\nWheel nut 108 Nm"))
    .toEqual(["Install the two bolts: Torque: 24.5 Nm (18 ft lb)", "Install the two bolts: Torque: 9 N.m", "Wheel nut 108 Nm"]);
});
it("finds trouble codes", () => expect(codesIn("p0301 and P0420, 90916 b1801")).toEqual(["P0301", "P0420", "B1801"]));
it("links Amayama only for Japanese makes, and escapes the number", () => {
  expect(siteLinks("4351212440", "Lexus").find((l) => l.site === "Amayama")?.url).toBe("https://www.amayama.com/en/part/toyota/4351212440");
  expect(siteLinks("A&B", "Ford").map((l) => l.site)).toEqual(["RockAuto", "eBay Motors", "PartSouq"]);
  expect(siteLinks("A&B")[0].url).toContain("partnum=A%26B");
});
it("gives long pages the space short pages leave", () => {
  const s = (n: number, len: number) => ({ n, id: n, crumbs: `p${n}`, body: "x".repeat(len), imageCount: 0 });
  const text = buildPrompt("q", "car", [s(1, 20000), s(2, 100)])[1].content;
  expect(text.match(/x{200,}/)![0].length).toBe(15900);
});
