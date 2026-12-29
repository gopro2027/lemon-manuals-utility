"use client";
import { useEffect, useState } from "react";
import { manualHref as href } from "@/lib/links";

interface Source { n: number; id: number; crumbs: string; path: string; images: string[] }
type Event =
  | { type: "sources"; sources: Source[] }
  | { type: "text"; text: string }
  | { type: "check"; unsupported: string[]; uncited: number; parts: boolean }
  | { type: "unavailable" | "error"; message: string }
  | { type: "empty" };

export function Answer(props: { question: string; terms: string; vehicleId: number; pages?: number[] }) {
  const [detailed, setDetailed] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <section className="mt-6" aria-label="Answer">
      <AnswerStream key={String(detailed)} {...props} detailed={detailed} onDone={setDone} />
      {done && !detailed && !props.pages && <button className="mt-2 text-blue underline-offset-4 hover:underline" onClick={() => setDetailed(true)}>Get a more detailed answer</button>}
    </section>
  );
}

function AnswerStream({ question, terms, vehicleId, pages, detailed, onDone }: {
  question: string; terms: string; vehicleId: number; pages?: number[]; detailed: boolean; onDone: (done: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [sources, setSources] = useState<Source[]>([]);
  const [bad, setBad] = useState<string[] | null>(null);
  const [uncited, setUncited] = useState(0);
  const [parts, setParts] = useState(false);
  const [note, setNote] = useState("");

  const pageList = pages?.join(",");
  useEffect(() => {
    const stop = new AbortController();
    const on = (e: Event) => {
      if (e.type === "sources") setSources(e.sources);
      else if (e.type === "text") setText((t) => t + e.text);
      else if (e.type === "check") { setBad(e.unsupported); setUncited(e.uncited); setParts(e.parts); onDone(true); }
      else if (e.type === "unavailable") setNote(`${e.message} The manual pages below still work.`);
      else if (e.type === "error") setNote(`The answer stopped: ${e.message}`);
    };
    (async () => {
      const res = await fetch("/api/answer", {
        method: "POST", signal: stop.signal, headers: { "content-type": "application/json" },
        body: JSON.stringify({ question, terms, vehicleId, detailed, ...(pageList && { pages: pageList.split(",").map(Number) }) }),
      });
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += value;
        const lines = buf.split("\n");
        buf = lines.pop()!;
        for (const l of lines) if (l) on(JSON.parse(l));
      }
    })().catch(() => { if (!stop.signal.aborted) setNote("The answer could not be loaded."); });
    return () => stop.abort();
  }, [question, terms, vehicleId, pageList, detailed, onDone]);

  const cited = sources.filter((s) => new RegExp(`\\[[\\d, ]*\\b${s.n}\\b[\\d, ]*\\]`).test(text));
  const images = [...new Map(cited.flatMap((s) => [...new Set(s.images)].slice(0, 3).map((src) => [src, { s, src }] as const))).values()].slice(0, 6);
  if (note && !text) return <p className="text-dim">{note}</p>;
  return (
    <div className="rounded-lg bg-sheet px-5 py-4">
      {!text && <p className="text-dim">{sources.length ? "Writing an answer…" : "Comparing pages…"}</p>}
      <div className="max-w-[70ch] whitespace-pre-wrap">
        {text.split(/(\[\d+(?:\s*,\s*\d+)*\]|\*\*[^*]+\*\*)/).map((part, i) => {
          if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
          if (!/^\[\d/.test(part)) return part;
          return part.match(/\d+/g)!.map((n) => {
            const s = sources.find((x) => x.n === Number(n));
            return s ? <a key={`${i}-${n}`} className="mx-0.5 font-semibold text-blue" href={href(vehicleId, s.path)} title={s.crumbs}>[{n}]</a> : null;
          });
        })}
      </div>
      {note && <p className="mt-3 text-red">{note}</p>}
      {bad && bad.length > 0 && <p className="mt-3 text-red">Check before you use this: {bad.join(", ")} {bad.length > 1 ? "do" : "does"} not appear in the manual pages.</p>}
      {parts && <p className="mt-3">Confirm fitment with the seller before buying. Manual parts tables often cover several variants.</p>}
      {uncited > 0 && <p className="mt-3 text-red">{uncited === 1 ? "One step has" : `${uncited} steps have`} no page reference and may not come from the manual.</p>}
      {images.length > 0 && (
        <ul className="mt-4 flex gap-3 overflow-x-auto pb-1">
          {images.map(({ s, src }) => (
            <li key={src} className="shrink-0">
              <a href={href(vehicleId, s.path)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- served from the local archive */}
                <img src={`/api/image?src=${encodeURIComponent(src)}`} alt={`From page ${s.n}: ${s.crumbs.split(" > ").pop()}`} className="h-36 rounded border border-line bg-white" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {bad && cited.length > 0 && (
        <ul className="mt-4 text-[0.95rem] text-dim">
          {cited.map((s) => <li key={s.id}>[{s.n}] <a className="underline-offset-4 hover:underline" href={href(vehicleId, s.path)}>{s.crumbs.split(" > ").slice(-3).join(" / ")}</a></li>)}
        </ul>
      )}
    </div>
  );
}
