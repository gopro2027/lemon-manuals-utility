"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import type { Job, PageLink } from "@/lib/job";
import { manualHref } from "@/lib/links";
import type { Vehicle } from "@/lib/vehicles/resolver";
import { Answer } from "./answer";
import { IndexNote, PartList, type IndexState } from "./parts";

type JobResult = Job & { vehicle: Vehicle; index: IndexState; ebay: boolean; error?: string };
const H2 = ({ children }: { children: React.ReactNode }) => <h2 className="mt-8 mb-2 font-display text-2xl font-medium">{children}</h2>;

/** Notes run long, so they go on their own line under the row they belong to. */
function LaborTable({ header, rows }: { header: string[]; rows: string[][] }) {
  const note = header.findIndex((h) => /^notes?$/i.test(h));
  const short = <T,>(row: T[]) => row.filter((_, i) => i !== note);
  return (
    <table className="w-full text-left">
      <thead><tr className="align-bottom text-dim">{short(header).map((h, i) => <th key={i} className="pr-4 font-normal">{h}</th>)}</tr></thead>
      <tbody>
        {rows.map((row, i) => (
          <Fragment key={i}>
            {short(row).some(Boolean) && <tr className="align-top">{short(row).map((c, k) => <td key={k} className="pr-4">{c}</td>)}</tr>}
            {note >= 0 && row[note] && <tr><td colSpan={header.length} className="pb-1 text-dim">{row[note]}</td></tr>}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

export function JobPage() {
  const params = useSearchParams();
  const v = params.get("v") ?? "";
  const job = params.get("job") ?? "";
  return <JobView key={`${v}|${job}`} v={v} job={job} />;
}

function JobView({ v, job }: { v: string; job: string }) {
  const router = useRouter();
  const [text, setText] = useState(job);
  const [r, setR] = useState<JobResult | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/job?${new URLSearchParams({ v, job })}`, { signal: stop.signal }).then((x) => x.json()).then(setR)
      .catch(() => { if (!stop.signal.aborted) setR({ error: "The job could not be loaded. Check that the server is still running." } as JobResult); });
    return () => stop.abort();
  }, [v, job]);
  const page = (p: PageLink) => <a className="text-blue underline-offset-4 hover:underline" href={manualHref(Number(v), p.path)}>{p.title}</a>;
  return (
    <main className="mx-auto w-full max-w-5xl px-5 pt-6 pb-20">
      <div className="no-print flex flex-wrap items-center gap-4">
        <Link className="text-blue underline-offset-4 hover:underline" href="/">New search</Link>
        <form className="flex min-w-60 flex-1 rounded bg-sheet" onSubmit={(e) => { e.preventDefault(); if (text.trim()) router.push(`/job?${new URLSearchParams({ v, job: text.trim() })}`); }}>
          <input className="min-w-0 flex-1 px-3 py-1.5 outline-none" aria-label="Job" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} />
          <button className="px-3 text-blue">Plan job</button>
        </form>
        <button className="text-blue underline-offset-4 hover:underline" onClick={() => window.print()}>Print</button>
      </div>
      {!r && <p className="mt-6 text-dim">Collecting the pages for this job…</p>}
      {r?.error && <p className="mt-6 text-red">{r.error}</p>}
      {r && !r.error && (
        <>
          <h1 className="mt-6 font-display text-4xl font-semibold">{r.component || job}</h1>
          <p className="text-dim">{r.vehicle.year} {r.vehicle.make} {r.vehicle.model} · {r.vehicle.engine}</p>

          {r.labor.length > 0 && <H2>Book time</H2>}
          {r.labor.map((l) => (
            <div key={l.page.id} className="mb-3 overflow-x-auto rounded-lg bg-sheet px-4 py-3">
              {r.labor.length > 1 && <p className="text-dim">{page(l.page)}</p>}
              <LaborTable header={l.header} rows={l.rows} />
            </div>
          ))}

          <H2>Steps</H2>
          {!r.exact && r.procedures.length > 0 && <p className="mb-2 text-red">No procedure is filed under this part. These are the closest pages, so check that they describe your job.</p>}
          {r.procedures.length === 0 && <p>This manual has no replacement steps for that. Try the part&apos;s full name.</p>}
          {r.procedures.length > 0 && (
            <>
              <p className="text-dim">From the manual:</p>
              <ul className="mb-2">{r.procedures.map((p) => <li key={p.id}>{page(p)}{p.note && <span className="text-red"> {p.note}</span>}</li>)}</ul>
              <Answer question={job} terms={job} vehicleId={r.vehicle.id} pages={r.procedures.map((p) => p.id)} />
            </>
          )}

          {r.torque.length > 0 && (
            <>
              <H2>Torque values</H2>
              <p className="mb-2 text-dim">Copied from the manual, not written by the language model.</p>
              <ul className="space-y-1 rounded-lg bg-sheet px-4 py-3">{r.torque.map((t) => <li key={t.text}>{t.text} <a className="no-print text-blue" href={manualHref(Number(v), t.page.path)}>Page</a></li>)}</ul>
            </>
          )}
          {r.fluids.length > 0 && (
            <>
              <H2>Fluids the steps mention</H2>
              <ul>{r.fluids.map((f) => <li key={f.name}>{f.name}{f.pages.map((p) => <span key={p.id} className="no-print"> · {page(p)}</span>)}</li>)}</ul>
            </>
          )}
          {r.parts.length > 0 && <><H2>Parts</H2><p className="mb-2 text-dim">Confirm fitment with the seller before buying.</p><PartList parts={r.parts} vehicleId={r.vehicle.id} ebay={r.ebay} /><IndexNote index={r.index} /></>}
        </>
      )}
    </main>
  );
}
