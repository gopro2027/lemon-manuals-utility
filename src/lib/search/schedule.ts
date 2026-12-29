/**
 * Maintenance schedule pages are flat lists: a bare "Replace" or "Inspect" line governs every item until the next one.
 * Read out of context, "inspect at 90,000" is easily mistaken for "replace at 90,000", so each item gets its action and mileage.
 */
const ACTION = /^(inspect|replace|rotate|tighten|torque|lubricate|check|reset|adjust|clean|repack|flush|drain|change|test)(\s*\/\s*[a-z]+)?$/i;

export const isSchedule = (crumbs: string) => /\bService Intervals\b/i.test(crumbs);

export function labelSchedule(crumbs: string, body: string): string {
  const at = crumbs.split(" > ").pop()!.trim();
  const out: string[] = [];
  let action = "";
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (ACTION.test(line)) action = line;
    else if (/[.:]$/.test(line) && out.length) out[out.length - 1] += ` (${line})`;
    else out.push(action ? `${action} at ${at}: ${line}` : line);
  }
  return out.join("\n");
}

/** For "how often" questions: what is being asked about, and whether it is to be replaced or inspected. */
export function scheduleQuestion(terms: string): { action: RegExp; item: string[] } | null {
  const t = terms.toLowerCase();
  if (!/\b(intervals?|how often|schedule|when (do|should|to|is)|due)\b/.test(t)) return null;
  const action = /\b(inspect\w*|check\w*)\b/.test(t) ? /^(inspect|check)/i : /\brotat/.test(t) ? /^rotate/i : /^(replace|change|flush|drain)/i;
  const skip = /^(intervals?|how|often|schedule|when|do|should|to|is|due|i|my|the|a|for|of|be|it|inspect\w*|check\w*|rotat\w*|replac\w*|chang\w*|flush\w*|drain\w*|service|maintenance|need|needs|what|whats)$/;
  const item = (t.match(/[a-z]+/g) ?? []).filter((w) => !skip.test(w)).map((w) => (w.length > 4 ? w.replace(/s$/, "") : w));
  return item.length ? { action, item } : null;
}

/** Only the lines about the item asked about, so neighbouring jobs cannot be mixed in. Unchanged if there are none. */
export function onlyItem(q: { item: string[] }, labelled: string): string {
  const lines = labelled.split("\n").filter((l) => q.item.every((w) => l.replace(/\(.*/, "").toLowerCase().includes(w)));
  return lines.join("\n") || labelled;
}

/** Mileage of the page if it lists the item under the action asked about, otherwise null. */
export function scheduleMatch(q: { action: RegExp; item: string[] }, crumbs: string, labelled: string): number | null {
  const hit = labelled.split("\n").some((l) => {
    const name = l.replace(/\(.*/, "").split(": ")[1]?.toLowerCase();
    return !!name && q.action.test(l) && q.item.every((w) => name.includes(w));
  });
  return hit ? Number(crumbs.split(" > ").pop()!.match(/\d+/)?.[0] ?? 1e9) : null;
}
