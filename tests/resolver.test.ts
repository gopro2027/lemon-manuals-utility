import { beforeAll, describe, expect, it } from "vitest";
import { openDb, type Db } from "../src/lib/db";
import { importVehicles } from "../src/lib/vehicles/import";
import { garageList, garageTouch, resolveVehicle, vehicleName } from "../src/lib/vehicles/resolver";

let db: Db;
const add = (d: "charm" | "lemon", make: string, year: number, model: string, engine: string) =>
  importVehicles(db, d, [{ make, years: [String(year)], model, engine, uriPath: `/${make}/${year}/${model} ${engine}/` }]);
beforeAll(() => {
  db = openDb(":memory:");
  for (const y of [1988, 1989, 1992]) {
    add("charm", "Toyota", y, "Corolla Wagon 4WD", "L4-1.6L (4A-FE)");
    add("charm", "Toyota", y, "Corolla Wagon 2WD", "L4-1.6L (4A-FE)");
    add("charm", "Toyota", y, "Corolla Sedan", "L4-1.6L (4A-FE)");
  }
  add("lemon", "Toyota", 1989, "Corolla", "GT-S, C50");
  for (const e of ["L4-2.7L (2TR-FE)", "V6-4.0L (1GR-FE)"]) for (const m of ["Tacoma 2WD", "Tacoma 4WD"]) add("charm", "Toyota", 2010, m, e);
  add("charm", "Toyota", 1994, "Supra", "L6-3.0L Turbo (2JZ-GTE)");
  add("charm", "Toyota", 1994, "Supra", "L6-3.0L (2JZ-GE)");
  add("charm", "Porsche", 1994, "911 Turbo", "F6-3.6L");
  add("charm", "Saab", 1994, "900 Turbo Convertible", "L4-2.0L");
  add("charm", "Subaru", 2004, "Impreza WRX STI", "F4-2.5L Turbo");
  add("lemon", "Subaru", 2015, "WRX", "2.0L");
  add("charm", "Mazda", 1991, "MX-5 Miata", "L4-1.6L");
  add("lemon", "Mazda", 2016, "3", "Sport, 2.0L");
  add("lemon", "Chevrolet", 2014, "Spark", "LS");
  add("lemon", "Chevrolet", 2014, "Chevy Express", "4.3L");
  add("charm", "Ford", 2010, "F 150 4WD", "V8-5.4L");
  add("charm", "Ford", 2010, "F 250 4WD", "V8-5.4L");
  add("lemon", "Alfa Romeo", 1960, "2000", "Spider");
  for (const e of ["LE", "XLE, 2.5L Eng", "XSE, 3.5L Eng"]) add("lemon", "Toyota", 2018, "Camry", e);
  add("charm", "Honda", 1994, "Civic", "L4-1.5L");
});

describe("resolveVehicle", () => {
  it.each([
    ["1989 ae95 corolla alltrac front brake rotor", "1989 Toyota Corolla Wagon 4WD L4-1.6L (4A-FE)", "front brake rotor"],
    ["2010 tacoma 2.7 4wd front hub torque", "2010 Toyota Tacoma 4WD L4-2.7L (2TR-FE)", "front hub torque"],
    ["2010 Tacoma 1GR-FE 2wd coolant", "2010 Toyota Tacoma 2WD V6-4.0L (1GR-FE)", "coolant"],
    ["1994 supra turbo boost leak", "1994 Toyota Supra L6-3.0L Turbo (2JZ-GTE)", "turbo boost leak"],
    ["2004 wrx sti timing belt", "2004 Subaru Impreza WRX STI F4-2.5L Turbo", "timing belt"],
    ["'91 miata clutch", "1991 Mazda MX-5 Miata L4-1.6L", "clutch"],
    ["2016 mazda 3 brake pads", "2016 Mazda 3 Sport, 2.0L", "brake pads"],
    ["2010 f150 oil", "2010 Ford F 150 4WD V8-5.4L", "oil"],
    ["2010 ford f-250 oil", "2010 Ford F 250 4WD V8-5.4L", "oil"],
    ["94 civic alternator", "1994 Honda Civic L4-1.5L", "alternator"],
    ["1994 honda civc alternator", "1994 Honda Civic L4-1.5L", "alternator"],
    ["1989 corolla gts clutch", "1989 Toyota Corolla GT-S, C50", "gts clutch"],
    ["2018 toyota camry le 2.5 oil capacity", "2018 Toyota Camry LE", "oil capacity"],
    ["2014 chevy spark spark plugs", "2014 Chevrolet Spark LS", "spark plugs"],
  ])("%s", (q, name, terms) => {
    const r = resolveVehicle(db, q);
    expect(r.vehicle && vehicleName(r.vehicle)).toBe(name);
    expect(r.terms).toBe(terms);
  });
  it("drops trim names but keeps system names", () => {
    expect(resolveVehicle(db, "2016 mazda 3 sport front brake").terms).toBe("front brake");
    expect(resolveVehicle(db, "1994 civic automatic transmission fluid").terms).toBe("automatic transmission fluid");
  });
  it.each(["head gasket torque", "P0420", "", "2014 chevy spark plug", "1994 turbo boost leak", "2000 psi fuel pressure", "1/2 inch socket"])(
    "does not invent a car for %j", (q) => expect(resolveVehicle(db, q).status).toBe("none"));
  it("asks when variants differ", () => {
    const r = resolveVehicle(db, "2010 tacoma oil capacity");
    expect(r.status).toBe("choose");
    expect(r.candidates).toHaveLength(4);
  });
  it("asks for the year", () => expect(resolveVehicle(db, "ae95 alltrac rotor")).toMatchObject({ status: "need-year", years: [1988, 1989, 1992] }));
  it("uses the garage to break a tie", () => {
    const pick = resolveVehicle(db, "2010 tacoma oil").candidates[2];
    garageTouch(db, pick.id);
    expect(resolveVehicle(db, "2010 tacoma oil", garageList(db).map((v) => v.id)).vehicle?.id).toBe(pick.id);
  });
});
