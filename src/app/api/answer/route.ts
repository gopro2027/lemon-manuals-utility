import { z } from "zod";
import { codesIn } from "@/lib/codes";
import { appDb } from "@/lib/db";
import { getLlm } from "@/lib/llm/llm";
import { buildPrompt, codeRequest, jobRequest, uncitedSteps, unsupportedNumbers, type Source } from "@/lib/search/answer";
import { pagesById, rerank, textSearch, wantedKinds } from "@/lib/search/search";
import { getVehicle, vehicleName } from "@/lib/vehicles/resolver";

const Body = z.object({
  question: z.string().min(1).max(500),
  terms: z.string().max(500),
  vehicleId: z.number().int(),
  detailed: z.boolean().default(false),
  /** Job planner: write up exactly these pages */
  pages: z.array(z.number().int()).max(6).optional(),
});

/** Streams one JSON object per line: sources, text, check, error. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const { question, terms, vehicleId, detailed, pages } = parsed.data;
  const db = appDb();
  const vehicle = getVehicle(db, vehicleId);
  if (!vehicle) return Response.json({ error: "Unknown vehicle" }, { status: 404 });
  const llm = getLlm();
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort());

  const stream = new ReadableStream({
    async start(ctl) {
      const enc = new TextEncoder();
      const send = (o: object) => ctl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        const problem = await llm.problem();
        if (problem) return void send({ type: "unavailable", message: problem });
        let rows = pages ? pagesById(db, vehicleId, pages) : textSearch(db, vehicleId, terms);
        if (!rows.length) return void send({ type: "empty" });
        if (!pages) rows = await rerank(db, llm, terms, rows, abort.signal);
        const sources: Source[] = rows.slice(0, pages ? 6 : detailed ? 8 : 5).map((r, i) => ({
          n: i + 1, id: r.id, crumbs: r.crumbs, body: r.body, note: r.note, imageCount: JSON.parse(r.images).length,
        }));
        send({ type: "sources", sources: sources.map((s, i) => ({ n: s.n, id: s.id, crumbs: s.crumbs, path: rows[i].path, kind: rows[i].kind, images: JSON.parse(rows[i].images) })) });
        let answer = "";
        const codes = codesIn(terms);
        const name = vehicleName(vehicle);
        for await (const text of llm.chat(buildPrompt(pages ? jobRequest(terms) : codes.length ? codeRequest(terms, codes) : terms || question, name, sources), { maxTokens: pages ? 1500 : detailed ? 1200 : 700, signal: abort.signal })) {
          answer += text;
          send({ type: "text", text });
        }
        send({ type: "check", unsupported: unsupportedNumbers(answer, sources, `${name} ${question}`), uncited: uncitedSteps(answer), parts: !pages && wantedKinds(terms).includes("parts") });
      } catch (e) {
        if (!abort.signal.aborted) send({ type: "error", message: (e as Error).message });
      } finally {
        try { ctl.close(); } catch { /* the browser already left */ }
      }
    },
    cancel: () => abort.abort(),
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}
