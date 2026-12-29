/** Asks the questions in eval/questions.json and reports speed and correctness. Usage: npm run bench [-- chat-model] */
import fs from "node:fs";
import { archive } from "../src/lib/archive/archive";
import { codesIn } from "../src/lib/codes";
import { config } from "../src/lib/config";
import { appDb } from "../src/lib/db";
import { getLlm } from "../src/lib/llm/llm";
import { buildPrompt, codeRequest, uncitedSteps, unsupportedNumbers } from "../src/lib/search/answer";
import { indexVehicle } from "../src/lib/search/indexer";
import { rerank, textSearch } from "../src/lib/search/search";
import { getVehicle, resolveVehicle, vehicleName } from "../src/lib/vehicles/resolver";

if (process.argv[2]) config.llm.chatModel = process.argv[2];
// "expect" lists acceptable answers; any one passes unless expectAll is set. "forbid" is a pattern for a known wrong claim.
const questions: { q: string; expect?: string[]; expectAll?: boolean; forbid?: string; refuse?: boolean }[] = JSON.parse(fs.readFileSync("eval/questions.json", "utf8")).filter((x: { q: string }) => !process.env.ONLY || new RegExp(process.env.ONLY).test(x.q));

async function main() {
  const db = appDb();
  const llm = getLlm();
  const problem = await llm.problem();
  if (problem) throw new Error(problem);
  let good = 0;
  const rows = [];
  for (const { q, expect, expectAll, forbid, refuse } of questions) {
    const r = resolveVehicle(db, q);
    if (!r.vehicle) { rows.push({ q, ok: "no car" }); continue; }
    const v = getVehicle(db, r.vehicle.id)!;
    const t0 = performance.now();
    await indexVehicle(db, archive(), v);
    const t = performance.now();
    const indexMs = Math.round(t - t0);
    const text = textSearch(db, v.id, r.terms);
    const ranked = text.length ? await rerank(db, llm, r.terms, text) : text;
    const tRank = performance.now();
    const sources = ranked.slice(0, 5).map((h, i) => ({ n: i + 1, id: h.id, crumbs: h.crumbs, body: h.body, note: h.note, imageCount: JSON.parse(h.images).length }));
    const codes = codesIn(r.terms);
    let answer = "";
    let first = 0;
    for await (const s of llm.chat(buildPrompt(codes.length ? codeRequest(r.terms, codes) : r.terms || q, vehicleName(v), sources), { maxTokens: 700 })) {
      first ||= performance.now();
      answer += s;
    }
    const end = performance.now();
    const refused = /don.t answer|do not answer|not (contain|include|provide|list|mention|have)|no (information|mention)/i.test(answer);
    const flat = answer.toLowerCase().replace(/[-\s]/g, "");
    // Quoting the right number while claiming the pages don't answer is still a failure
    const ok = forbid && new RegExp(forbid, "i").test(answer) ? false : refuse ? refused : !/^\W*the manual pages i found don.t answer/i.test(answer) && expect![expectAll ? "every" : "some"]((e) => flat.includes(e.toLowerCase()));
    if (ok) good++;
    const has = (list: typeof text) => (expect ? list.slice(0, 5).some((h) => expect.some((e) => `${h.crumbs} ${h.body}`.toLowerCase().includes(e.toLowerCase()))) : "-");
    rows.push({ q: r.terms, ok, indexMs, textTop5: has(text), rankTop5: has(ranked), rankMs: Math.round(tRank - t), firstMs: Math.round(first - t), totalMs: Math.round(end - t) });
    console.log(`\n${ok ? "PASS" : "FAIL"} ${q}\n${answer.trim()}\n  flagged: ${unsupportedNumbers(answer, sources, `${vehicleName(v)} ${q}`).join(", ") || "none"} | uncited steps: ${uncitedSteps(answer)} | sources: ${sources.map((s) => s.crumbs.split(" > ").slice(-2).join("/")).join(" ; ")}`);
  }
  console.table(rows);
  console.log(`${llm.chatModel}: ${good}/${questions.length} correct`);
}
main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
