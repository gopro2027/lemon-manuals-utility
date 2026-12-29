import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { openDb } from "../src/lib/db";
import { importVehicles } from "../src/lib/vehicles/import";

let server: http.Server;
let requests: { url: string; body: { think?: boolean; messages?: { content: string }[]; input?: string[] } }[] = [];
let models = ["chat:1", "embed:1"];
const db = openDb(":memory:");

beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    requests.push({ url: req.url!, body });
    if (req.url === "/api/tags") return void res.end(JSON.stringify({ models: models.map((name) => ({ name })) }));
    // The fake embedder puts the "axle nut" page closest to the question
    if (req.url === "/api/embed") return void res.end(JSON.stringify({ embeddings: body.input.map((t: string, i: number) => (i === 0 || t.includes("Axle Nut") ? [1, 0] : [0, 1])) }));
    const line = JSON.stringify({ message: { content: "Torque is 235 Nm [1], " } }) + "\n" + JSON.stringify({ message: { content: "or 999 Nm." } }) + "\n";
    res.write(line.slice(0, 20)); // split mid-line, as real networks do
    setTimeout(() => res.end(line.slice(20)), 10);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  vi.stubEnv("LLM_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv("CHAT_MODEL", "chat:1");
  vi.stubEnv("EMBED_MODEL", "embed:1");
  vi.resetModules(); // config reads the environment when it loads
  (globalThis as unknown as { __db: unknown }).__db = db;
  importVehicles(db, "charm", [{ make: "Acme", years: ["1999"], model: "Rocket", engine: "V8", uriPath: "/Acme/1999/Rocket/" }]);
  const add = db.prepare("INSERT INTO page(vehicle_id, scope, path, key, kind, crumbs, body, images) VALUES (1,'v1',?,?,'spec',?,?,'[]')");
  add.run("a/", "1", "Front Hub Torque", "hub torque torque hub 10 Nm");
  add.run("b/", "2", "Axle Nut", "front hub nut torque 235 Nm");
});
afterAll(() => { server.close(); vi.unstubAllEnvs(); });

const ask = async (over = {}) => {
  const { POST } = await import("../src/app/api/answer/route");
  const res = await POST(new Request("http://x/", { method: "POST", body: JSON.stringify({ question: "front hub torque", terms: "front hub torque", vehicleId: 1, ...over }) }));
  return { status: res.status, events: (await res.text()).trim().split("\n").map((l) => JSON.parse(l)) };
};

it("streams sources, text and a number check", async () => {
  const { events } = await ask();
  expect(events.map((e) => e.type)).toEqual(["sources", "text", "text", "check"]);
  expect(events[0].sources[0].crumbs).toBe("Axle Nut");
  expect(events[3]).toEqual({ type: "check", unsupported: ["999"], uncited: 0, parts: expect.any(Boolean) });
  const chat = requests.find((r) => r.url === "/api/chat")!;
  expect(chat.body.think).toBe(false);
  expect(chat.body.messages![1].content).toContain("235 Nm");
});
it("reuses cached page vectors", async () => {
  requests = [];
  await ask();
  expect(requests.find((r) => r.url === "/api/embed")!.body.input).toHaveLength(1);
});
it("says which model is missing, and reports pages that do not exist", async () => {
  models = ["chat:1"];
  expect((await ask()).events).toEqual([{ type: "unavailable", message: "Ollama needs these models downloaded: embed:1." }]);
  models = ["chat:1", "embed:1"];
  expect((await ask({ terms: "zebra" })).events).toEqual([{ type: "empty" }]);
  expect((await ask({ vehicleId: 99 })).status).toBe(404);
});
