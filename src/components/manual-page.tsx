"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function ManualPage() {
  const params = useSearchParams();
  const v = params.get("v") ?? "";
  const path = params.get("path") ?? "";
  const parts = path.split("/").filter(Boolean);
  const to = (n: number) => `/manual?v=${v}&path=${encodeURIComponent(n ? parts.slice(0, n).join("/") + "/" : "")}`;
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-baseline gap-x-5 gap-y-1 px-5 py-3">
        <Link href="/" className="font-display text-xl font-semibold">Manual search</Link>
        <nav aria-label="Location in manual" className="text-[0.95rem] text-dim">
          <Link className="underline-offset-4 hover:underline" href={to(0)}>Vehicle</Link>
          {parts.map((p, i) => (
            <span key={i}>
              {" / "}
              <Link className="underline-offset-4 hover:underline" aria-current={i === parts.length - 1 ? "page" : undefined} href={to(i + 1)}>{decode(p)}</Link>
            </span>
          ))}
        </nav>
      </header>
      <iframe
        title={parts.length ? decode(parts[parts.length - 1]) : "Manual contents"}
        className="w-full flex-1 bg-white"
        // Same-origin lets images load. Scripts stay off, here and in the page's own content policy.
        sandbox="allow-same-origin allow-top-navigation-by-user-activation"
        src={`/api/manual?v=${encodeURIComponent(v)}&path=${encodeURIComponent(path)}`}
      />
    </div>
  );
}
