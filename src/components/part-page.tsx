"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { Usage } from "@/lib/parts/store";
import type { SiteLink } from "@/lib/parts/sites";
import { IndexNote, SiteLinks, yearRanges, type IndexState } from "./parts";

interface PartResult { oem: string; cars: (Omit<Usage, "vehicleIds"> & { versions: number })[]; links: SiteLink[]; index: IndexState; ebay: boolean; error?: string }

export function PartPage() {
  const n = useSearchParams().get("n") ?? "";
  const [r, setR] = useState<PartResult | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/part?n=${encodeURIComponent(n)}`, { signal: stop.signal }).then((x) => x.json()).then(setR)
      .catch(() => { if (!stop.signal.aborted) setR({ error: "The part could not be loaded. Check that the server is still running." } as PartResult); });
    return () => stop.abort();
  }, [n]);
  return (
    <main className="mx-auto w-full max-w-5xl px-5 pt-6 pb-20">
      <Link className="text-blue underline-offset-4 hover:underline" href="/">New search</Link>
      {!r && <p className="mt-6 text-dim">Looking up the part…</p>}
      {r?.error && <p className="mt-6 text-red">{r.error}</p>}
      {r && !r.error && (
        <>
          <h1 className="mt-4 font-display text-4xl font-semibold tracking-wide">{r.oem}</h1>
          <SiteLinks oem={r.oem} links={r.links} ebay={r.ebay} />
          <h2 className="mt-8 mb-1 font-display text-2xl font-medium">{r.cars.length ? `Listed for ${r.cars.length} model${r.cars.length > 1 ? "s" : ""}` : "No car lists this number"}</h2>
          {r.cars.length > 0 && <p className="mb-3 text-dim">These manuals list the identical number. One table often covers several versions of a car, so compare the description and confirm with the seller.</p>}
          <ul className="divide-y divide-line rounded-lg bg-sheet">
            {r.cars.map((c) => (
              <li key={`${c.make} ${c.model}`} className="px-4 py-2.5">
                <span className="font-medium">{c.make} {c.model}</span> {yearRanges(c.years)}
                <p className="text-dim">{c.labels.slice(0, 3).join("; ")}</p>
              </li>
            ))}
          </ul>
          <IndexNote index={r.index} />
        </>
      )}
    </main>
  );
}
