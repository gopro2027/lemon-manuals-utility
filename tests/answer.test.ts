import { describe, expect, it } from "vitest";
import { buildPrompt, codeRequest, uncitedSteps, unsupportedNumbers } from "../src/lib/search/answer";

const src = [{ crumbs: "Axle Nut", body: "Torque 235 Nm (2,396 kgf-cm, 173 ft-lbf)\nFront | TOY | 4351212440 | 109.34\nGap 0.031 in" }];
describe("unsupportedNumbers", () => {
  it("accepts numbers from the source, whatever the formatting", () =>
    expect(unsupportedNumbers("1. Torque to 235Nm (173 ft-lbf) [1].\n2. Part 43512-12440, gap 0.031 in [1, 2].", src)).toEqual([]));
  it("matches sequences the manual writes with spaces", () => {
    const order = [{ crumbs: "", body: "Firing Order: 1 - 3 - 4 - 2" }];
    expect(unsupportedNumbers("Firing order 1-3-4-2", order)).toEqual([]);
    expect(unsupportedNumbers("Firing order 1-4-3-2", order)).toEqual(["1-4-3-2"]);
  });
  it("flags anything else", () =>
    expect(unsupportedNumbers("Torque 253 Nm [1], part 4351212441, code P0301", src)).toEqual(["253", "4351212441", "P0301"]));
  it("allows numbers from the question", () => expect(unsupportedNumbers("Your 2010 Tacoma", src, "2010 Tacoma")).toEqual([]));
});
it("turns a code plus symptoms into a full request", () => {
  expect(codeRequest("P0301 rough idle", ["P0301"])).toMatch(/trouble code P0301 .*reports: rough idle\./);
  expect(codeRequest("what does P0301 mean", ["P0301"])).not.toContain("reports");
});
it("counts steps that cite nothing", () => {
  expect(uncitedSteps("9. Install the pump with the 10 bolts:\n   - Tighten bolt A to 21 Nm [2].")).toBe(0);
  expect(uncitedSteps("1. Remove the front wheel first [1].\n2. Check the coil, a very common cause.")).toBe(1);
  expect(uncitedSteps("Follow these steps from page [1]:\n\n**Removal**\n* Remove the two caliper bolts\n* Remove the brake caliper itself")).toBe(0);
  expect(uncitedSteps("P0301 is a misfire [1].\n\n**Troubleshooting:**\n1. Inspect the spark plug and the coil")).toBe(1);
});
it("keeps the prompt inside the budget and marks image-only pages", () => {
  const p = buildPrompt("q", "car", [{ n: 1, id: 1, crumbs: "A", body: "x".repeat(50000), imageCount: 0 }, { n: 2, id: 2, crumbs: "B", body: "", imageCount: 2 }]);
  expect(p[1].content.length).toBeLessThan(17000);
  expect(p[1].content).toContain("The content is in an image");
});
