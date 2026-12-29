import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const seen: { url: string; auth?: string; body: string }[] = [];
let failSearch = false;
const server = http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  seen.push({ url: req.url!, auth: req.headers.authorization, body });
  res.setHeader("content-type", "application/json");
  if (req.url!.startsWith("/identity")) return void res.end(JSON.stringify({ access_token: "tok", expires_in: 7200 }));
  if (failSearch) { res.statusCode = 429; return void res.end("{}"); }
  res.end(JSON.stringify({ itemSummaries: [
    { title: "Rotor", price: { value: "20.00", currency: "USD" }, condition: "New", itemWebUrl: "https://www.ebay.com/itm/1", image: { imageUrl: "x" } },
    { title: "Bad link", itemWebUrl: "https://ebay.com.example.org/1" },
  ] }));
});
let api: typeof import("../src/lib/parts/ebay");
beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  vi.stubEnv("EBAY_API_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv("EBAY_CLIENT_ID", "test-id");
  vi.stubEnv("EBAY_CLIENT_SECRET", "test-secret");
  vi.resetModules();
  api = await import("../src/lib/parts/ebay");
});
afterAll(() => { server.close(); vi.unstubAllEnvs(); });

it("signs in once, sends only the part number, and drops links that are not eBay", async () => {
  expect(await api.ebaySearch("4351212440")).toEqual([{ title: "Rotor", price: "20.00 USD", condition: "New", url: "https://www.ebay.com/itm/1", image: "x" }]);
  await api.ebaySearch("4351212440");
  expect(seen.map((s) => s.url)).toEqual(["/identity/v1/oauth2/token", ...Array(2).fill("/buy/browse/v1/item_summary/search?q=4351212440&category_ids=6030&limit=8")]);
  expect(seen[0].auth).toBe(`Basic ${Buffer.from("test-id:test-secret").toString("base64")}`);
  expect(seen[1].auth).toBe("Bearer tok");
});
it("reports a failed search", async () => {
  failSearch = true;
  await expect(api.ebaySearch("1234")).rejects.toThrow("error 429");
});
