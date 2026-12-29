"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Hit } from "@/lib/search/search";
import type { Vehicle } from "@/lib/vehicles/resolver";
import { codesIn } from "@/lib/codes";
import { manualHref } from "@/lib/links";
import { Answer } from "./answer";
import { PartsAndCodes } from "./parts";

interface Result {
  status: "match" | "choose" | "need-year" | "none" | "part";
  oem?: string;
  assumed?: boolean;
  vehicle: Vehicle | null;
  candidates: Vehicle[];
  years: number[];
  terms: string;
  missing?: number;
  hits: Hit[];
  error?: string;
}

const KIND: Record<Hit["kind"], string> = {
  parts: "Part numbers", labor: "Labor time", bulletin: "Bulletin", dtc: "Trouble code",
  diagram: "Diagram or location", spec: "Specification", procedure: "Procedure", other: "Reference",
};
const EXAMPLES = ["1989 Corolla AE95 front brake rotor part number", "2010 Tacoma 4WD 2.7 P0301", "'91 Miata spark plug gap"];

export const carName = (v: Vehicle) => `${v.year} ${v.make} ${v.model}`;

export function Search() {
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const v = params.get("v") ?? "";
  return <SearchView key={`${q}|${v}`} q={q} v={v} />;
}

function SearchView({ q, v }: { q: string; v: string }) {
  const router = useRouter();
  const [text, setText] = useState(q);
  const [result, setResult] = useState<Result | null>(null);
  const [garage, setGarage] = useState<Vehicle[]>([]);
  const [setup, setSetup] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const stop = new AbortController();
    const load = async () => {
      if (q) {
        try {
          const res = await fetch(`/api/search?${new URLSearchParams({ q, ...(v && { v }) })}`, { signal: stop.signal });
          const found: Result = await res.json();
          if (found.status === "part") return router.replace(`/part?n=${found.oem}`);
          setResult(found);
        } catch {
          if (!stop.signal.aborted) setResult({ status: "none", vehicle: null, candidates: [], years: [], terms: q, hits: [], error: "The search server did not respond. Check that it is still running." });
        }
      }
      const [cars, status] = await Promise.all(["/api/garage", "/api/status"].map((u) => fetch(u, { signal: stop.signal }).then((r) => r.json())));
      setGarage(cars);
      if (!status.vehicles) setSetup("No vehicles are loaded. Set ARCHIVE_DIR in .env.local, then run: npm run import-vehicles");
    };
    load().catch(() => {});
    return () => stop.abort();
  }, [q, v, router]);

  const go = (question: string, vehicle?: number) => {
    if (!question.trim()) return input.current?.focus();
    router.push(`/?${new URLSearchParams({ q: question.trim(), ...(vehicle && { v: String(vehicle) }) })}`);
  };
  const remove = async (id: number) => setGarage(await fetch(`/api/garage?v=${id}`, { method: "DELETE" }).then((r) => r.json()));
  const busy = !!q && !result;

  return (
    <main className={`mx-auto w-full max-w-5xl px-5 pb-20 ${q ? "pt-6" : "pt-[16vh]"}`}>
      {!q && <h1 className="mb-6 max-w-[18ch] font-display text-5xl leading-[1.02] font-semibold sm:text-6xl">What are you fixing?</h1>}
      <form role="search" onSubmit={(e) => { e.preventDefault(); go(text); }}>
        <div className="flex overflow-hidden rounded-t-lg bg-sheet">
          <input
            ref={input} value={text} onChange={(e) => setText(e.target.value)} autoFocus={!q} maxLength={500}
            aria-label="Car and question" placeholder="Year, model and what you need"
            className="min-w-0 flex-1 px-5 py-4 text-xl outline-none placeholder:text-dim"
          />
          <button className="px-6 font-display text-xl font-semibold text-blue hover:bg-bench">Search</button>
        </div>
        <div aria-hidden className={`wire h-2 rounded-b-lg ${busy ? "wire-run" : ""}`} />
      </form>
      <p aria-live="polite" className="sr-only">{busy ? "Searching" : result ? `${result.hits.length} pages found` : ""}</p>

      {setup && <p className="mt-6 text-red">{setup}</p>}
      {busy && <p className="mt-6 text-dim">Reading the manual. The first search for a car takes a few seconds.</p>}
      {result?.error && <p className="mt-6 text-red">{result.error}</p>}
      {result && !result.error && <Results q={q} result={result} go={go} />}

      {!q && (
        <section className="mt-12 grid gap-10 sm:grid-cols-2">
          <div>
            <h2 className="mb-2 font-display text-2xl font-medium">Your garage</h2>
            {garage.length === 0 && <p className="text-dim">Cars you search for are kept here.</p>}
            <ul>
              {garage.map((car, i) => (
                <li key={car.id} className="flex items-baseline justify-between gap-3 py-1.5">
                  <a className="underline-offset-4 hover:underline" href={manualHref(car.id, "")}>
                    {carName(car)} <span className="text-dim">{car.engine}</span>
                    {i === 0 && <span className="text-dim"> (used when you don&apos;t name a car)</span>}
                  </a>
                  <button className="text-dim hover:text-red" aria-label={`Remove ${carName(car)}`} onClick={() => remove(car.id)}>Remove</button>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="mb-2 font-display text-2xl font-medium">Try</h2>
            <ul>
              {EXAMPLES.map((e) => (
                <li key={e} className="py-1.5"><button className="text-left text-blue underline-offset-4 hover:underline" onClick={() => go(e)}>{e}</button></li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </main>
  );
}

function Results({ q, result, go }: { q: string; result: Result; go: (q: string, v?: number) => void }) {
  const { vehicle, candidates, hits } = result;
  if (!vehicle) {
    if (result.status === "need-year")
      return (
        <section className="mt-8">
          <h2 className="mb-3 font-display text-2xl font-medium">Which year is it?</h2>
          <ul className="flex flex-wrap gap-2">
            {result.years.map((y) => (
              <li key={y}><button className="rounded bg-sheet px-3 py-1.5 hover:text-blue" onClick={() => go(`${y} ${q}`)}>{y}</button></li>
            ))}
          </ul>
        </section>
      );
    if (result.status === "none") return <p className="mt-8">Add the year and model, for example &ldquo;2010 Tacoma {result.terms}&rdquo;.</p>;
    return (
      <section className="mt-8">
        <h2 className="mb-1 font-display text-2xl font-medium">Which one do you have?</h2>
        <p className="mb-3 text-dim">Specs can differ between these. Your choice is remembered.</p>
        <CarList cars={candidates} pick={(id) => go(q, id)} />
      </section>
    );
  }
  return (
    <>
      <section className="mt-6">
        <h1 className="font-display text-3xl font-semibold">{carName(vehicle)}</h1>
        <p className="text-dim">
          {vehicle.engine}
          {result.assumed && " (the last car you searched)"}
          {" · "}
          <a className="text-blue underline-offset-4 hover:underline" href={manualHref(vehicle.id, "")}>Browse the full manual</a>
        </p>
        {candidates.length > 0 && (
          <details className="mt-1">
            <summary className="cursor-pointer text-blue">Not your car? {candidates.length} similar</summary>
            <div className="mt-2"><CarList cars={candidates} pick={(id) => go(q, id)} /></div>
          </details>
        )}
        {!!result.missing && <p className="mt-2 text-red">Part of this manual is not downloaded yet, so some pages are missing from the results.</p>}
      </section>
      {result.terms && hits.length > 0 && (
        <>
          <Answer question={q} terms={result.terms} vehicleId={vehicle.id} />
          {!codesIn(result.terms).length && <a className="mt-2 inline-block text-blue underline-offset-4 hover:underline" href={`/job?${new URLSearchParams({ v: String(vehicle.id), job: result.terms })}`}>Plan this as a job</a>}
        </>
      )}
      {result.terms && <PartsAndCodes terms={result.terms} vehicleId={vehicle.id} />}
      <section className="mt-8">
        <h2 className="mb-3 font-display text-2xl font-medium">Manual pages</h2>
        {hits.length === 0 && <p>{result.terms ? "No page matches those words. Try a simpler part or system name." : "Add what you need, such as a part, a trouble code or a spec."}</p>}
        <ol className="space-y-3">
          {hits.map((h) => {
            const crumbs = h.crumbs.split(" > ");
            return (
              <li key={h.id} className="flex overflow-hidden rounded-lg bg-sheet">
                <div aria-hidden className={`wire wire-${h.kind} w-2.5 shrink-0`} />
                <a href={manualHref(vehicle.id, h.path)} className="group min-w-0 flex-1 px-4 py-3">
                  <p className="text-sm text-dim">{KIND[h.kind]}{h.images.length > 0 && ` · ${h.images.length} image${h.images.length > 1 ? "s" : ""}`}</p>
                  <h3 className="font-medium text-blue underline-offset-4 group-hover:underline">{crumbs.slice(-3).join(" / ")}</h3>
                  {h.note && <p className="text-red">{h.note}</p>}
                  <Snippet text={h.snippet} />
                </a>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}

function Snippet({ text }: { text: string }) {
  if (!text.trim()) return <p className="text-dim">This page is an image. Open it to see the content.</p>;
  return (
    <p className="line-clamp-2 break-words text-dim">
      {text.split(/(\x02[^\x03]*\x03)/).map((s, i) => (s.startsWith("\x02") ? <mark key={i} className="bg-transparent font-semibold text-ink">{s.slice(1, -1)}</mark> : s))}
    </p>
  );
}

function CarList({ cars, pick }: { cars: Vehicle[]; pick: (id: number) => void }) {
  return (
    <ul className="max-h-96 divide-y divide-line overflow-y-auto rounded-lg bg-sheet">
      {cars.map((c) => (
        <li key={c.id}>
          <button className="w-full px-4 py-2.5 text-left hover:text-blue" onClick={() => pick(c.id)}>
            {carName(c)} <span className="text-dim">{c.engine} · {c.db === "charm" ? "CHARM, may have part numbers" : "LEMON"}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
