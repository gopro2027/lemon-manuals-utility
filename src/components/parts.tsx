"use client";
import { useEffect, useState } from "react";
import type { CodeInfo } from "@/lib/dtc";
import type { EbayItem } from "@/lib/parts/ebay";
import type { FoundPart } from "@/lib/parts/lookup";
import type { SiteLink } from "@/lib/parts/sites";
import { manualHref } from "@/lib/links";

export interface IndexState { scanned: number; total: number }
interface PartsResult { asked: boolean; components: string[]; parts: FoundPart[]; codes: CodeInfo[]; index: IndexState; ebay: boolean; error?: string }

/** [1988, 1989, 1990, 1992] becomes "1988–1990, 1992" */
export function yearRanges(years: number[]): string {
  const out: [number, number][] = [];
  for (const y of years) {
    const last = out.at(-1);
    if (last && y === last[1] + 1) last[1] = y;
    else out.push([y, y]);
  }
  return out.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(", ");
}

export function IndexNote({ index }: { index: IndexState }) {
  if (index.scanned >= index.total) return null;
  return (
    <p className="mt-2 text-dim">
      {index.scanned
        ? `The part number index covers ${index.scanned.toLocaleString("en")} of ${index.total.toLocaleString("en")} cars so far, so more matches may appear.`
        : "To see which other cars use a part, build the part number index once: npm run index-parts"}
    </p>
  );
}

export function PartsAndCodes({ terms, vehicleId }: { terms: string; vehicleId: number }) {
  const [r, setR] = useState<PartsResult | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/parts?${new URLSearchParams({ v: String(vehicleId), terms })}`, { signal: stop.signal }).then((x) => x.json()).then(setR).catch(() => {});
    return () => stop.abort();
  }, [terms, vehicleId]);
  if (!r || r.error) return null;
  return (
    <>
      {r.codes.map((c) => <Code key={c.code} info={c} vehicleId={vehicleId} />)}
      {r.parts.length > 0 && (r.asked ? (
        <section className="mt-8">
          <h2 className="mb-3 font-display text-2xl font-medium">Part numbers</h2>
          <PartList parts={r.parts} vehicleId={vehicleId} ebay={r.ebay} />
          <IndexNote index={r.index} />
        </section>
      ) : (
        <details className="mt-6">
          <summary className="cursor-pointer font-display text-2xl font-medium">Part numbers for {r.components.join(", ")}</summary>
          <div className="mt-3"><PartList parts={r.parts} vehicleId={vehicleId} ebay={r.ebay} /><IndexNote index={r.index} /></div>
        </details>
      ))}
    </>
  );
}

function Code({ info, vehicleId }: { info: CodeInfo; vehicleId: number }) {
  const pages = (list: { path: string; title: string }[]) => (
    <ul>{list.map((p) => <li key={p.path}><a className="text-blue underline-offset-4 hover:underline" href={manualHref(vehicleId, p.path)}>{p.title}</a></li>)}</ul>
  );
  const part = (name: string) => `/?${new URLSearchParams({ q: `${name} part number`, v: String(vehicleId) })}`;
  return (
    <section className="mt-8" aria-label={`Trouble code ${info.code}`}>
      <h2 className="mb-3 font-display text-2xl font-medium">Trouble code {info.code}</h2>
      <div className="flex overflow-hidden rounded-lg bg-sheet">
        <div aria-hidden className="wire wire-dtc w-2.5 shrink-0" />
        <div className="grid min-w-0 flex-1 gap-5 px-4 py-3 sm:grid-cols-2">
          <div>
            <h3 className="font-medium">Factory test steps</h3>
            {info.tests.length ? pages(info.tests) : <p className="text-dim">This manual has no page filed under {info.code}. Check that the code was read correctly.</p>}
          </div>
          {info.bulletins.length > 0 && <div><h3 className="font-medium">Bulletins that mention it</h3>{pages(info.bulletins)}</div>}
          {info.parts.length > 0 && (
            <div className="sm:col-span-2">
              <h3 className="font-medium">Parts named in the test steps</h3>
              <p className="text-dim">Test before you replace anything. A part is listed because the steps mention it, not because it is likely to have failed.</p>
              <ul className="mt-1 flex flex-wrap gap-x-4">{info.parts.map((p) => <li key={p.name}><a className="text-blue underline-offset-4 hover:underline" href={part(p.name)}>{p.name}</a></li>)}</ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function PartList({ parts, vehicleId, ebay }: { parts: FoundPart[]; vehicleId: number; ebay: boolean }) {
  return (
    <ul className="space-y-3">
      {parts.map((p) => (
        <li key={p.oem} className="flex overflow-hidden rounded-lg bg-sheet">
          <div aria-hidden className="wire wire-parts w-2.5 shrink-0" />
          <div className="min-w-0 flex-1 px-4 py-3">
            <p><a className="font-display text-2xl font-semibold tracking-wide text-blue underline-offset-4 hover:underline" href={`/part?n=${p.oem}`}>{p.oem}</a> <span className="text-dim">{p.maker}</span></p>
            <p>{p.component}{p.detail && p.detail !== p.component && `: ${p.detail}`}</p>
            <p className="text-dim">
              {p.price && `List price when the manual was made: $${p.price}. `}{p.notes && `${p.notes} `}
              <a className="underline underline-offset-4" href={manualHref(vehicleId, p.path)}>Manual page</a>
            </p>
            <SiteLinks oem={p.oem} links={p.links} ebay={ebay} />
            {p.otherCount > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer">Same number on {p.otherCount} other model{p.otherCount > 1 && "s"}, such as {p.others.slice(0, 2).map((o) => `${o.make} ${o.model}`).join(" and ")}</summary>
                <ul className="mt-1">
                  {p.others.map((o) => <li key={`${o.make} ${o.model}`}>{o.make} {o.model} <span className="text-dim">{yearRanges(o.years)}{o.labels[0] && ` · ${o.labels[0]}`}</span></li>)}
                </ul>
                {p.otherCount > p.others.length && <a className="text-blue underline-offset-4 hover:underline" href={`/part?n=${p.oem}`}>See all {p.otherCount}</a>}
              </details>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SiteLinks({ oem, links, ebay }: { oem: string; links: SiteLink[]; ebay: boolean }) {
  const [items, setItems] = useState<EbayItem[] | null>(null);
  const [error, setError] = useState("");
  const load = () => fetch(`/api/ebay?n=${oem}`).then((r) => r.json()).then((r) => (r.error ? setError(r.error) : setItems(r.items))).catch(() => setError("eBay could not be reached."));
  return (
    <div className="no-print mt-1">
      <ul className="flex flex-wrap gap-x-4">
        {links.map((l) => <li key={l.site}><a className="text-blue underline-offset-4 hover:underline" href={l.url} target="_blank" rel="noopener noreferrer" title={l.hint}>{l.site}</a></li>)}
        {ebay && !items && <li><button className="text-blue underline-offset-4 hover:underline" onClick={load}>Show eBay prices here</button></li>}
      </ul>
      {error && <p className="text-red">{error}</p>}
      {items && (items.length === 0 ? <p className="text-dim">No eBay listings for this number right now.</p> : (
        <ul className="mt-1">{items.map((i) => <li key={i.url}><a className="text-blue underline-offset-4 hover:underline" href={i.url} target="_blank" rel="noopener noreferrer">{i.title}</a> <span className="text-dim">{[i.price, i.condition].filter(Boolean).join(" · ")}</span></li>)}</ul>
      ))}
    </div>
  );
}
