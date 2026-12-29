import { describe, expect, it } from "vitest";
import { labelSchedule, onlyItem, scheduleMatch, scheduleQuestion } from "../src/lib/search/schedule";

const page = (miles: string, body: string) => {
  const crumbs = `Maintenance > Service Intervals > Normal Service > ${miles}`;
  return [crumbs, labelSchedule(crumbs, body)] as const;
};
const inspect = page("90000 MI or 144000 KM", "Inspect\n\nTiming Belt\n\nPerform every 30 months.\n\nReplace\n\nOil Filter, Engine");
const replace = page("105000 MI or 168000 KM", "Inspect\n\nBrake Hose/Line\n\nReplace\n\nTiming Belt\n\nPerform every 105 months.");

describe("maintenance schedules", () => {
  it("puts the action and mileage on every item", () => {
    expect(inspect[1]).toBe("Inspect at 90000 MI or 144000 KM: Timing Belt (Perform every 30 months.)\nReplace at 90000 MI or 144000 KM: Oil Filter, Engine");
  });
  it("does not confuse inspecting with replacing", () => {
    const q = scheduleQuestion("timing belt replacement interval")!;
    expect(scheduleMatch(q, ...inspect)).toBeNull();
    expect(scheduleMatch(q, ...replace)).toBe(105000);
    expect(scheduleMatch(scheduleQuestion("how often should I inspect the timing belt")!, ...inspect)).toBe(90000);
  });
  it("keeps only the item asked about", () => {
    const q = scheduleQuestion("timing belt replacement interval")!;
    expect(onlyItem(q, replace[1])).toBe("Replace at 105000 MI or 168000 KM: Timing Belt (Perform every 105 months.)");
    expect(onlyItem({ item: ["coolant"] }, replace[1])).toBe(replace[1]);
  });
  it("ignores questions that are not about intervals", () => {
    expect(scheduleQuestion("timing belt replacement")).toBeNull();
  });
});
