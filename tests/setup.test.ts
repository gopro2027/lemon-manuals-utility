import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { findArchive, modelFor, setEnv } from "../src/lib/setup";

it("finds the archive inside wrapper folders", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-"));
  const real = path.join(dir, "abc123", "manuals");
  fs.mkdirSync(path.join(real, "charm"), { recursive: true });
  expect(findArchive(dir)).toBeNull();
  fs.writeFileSync(path.join(real, "charm", "index.json"), "{}");
  expect(findArchive(dir)).toBe(real);
  expect(findArchive(real, 0)).toBe(real);
  expect(findArchive(path.join(dir, "missing"))).toBeNull();
  fs.rmSync(dir, { recursive: true });
});
it("updates only the named settings", () => {
  expect(setEnv("# note\nA=1\nB=2", { A: "E:/my manuals", C: "$&" })).toBe('# note\nA="E:/my manuals"\nB=2\nC=$&\n');
});
it("picks a model by graphics memory", () => expect([10240, 8192, 4096, null].map(modelFor)).toEqual(["qwen3.5:4b", "qwen3.5:4b", "qwen3.5:2b", "qwen3.5:2b"]));
