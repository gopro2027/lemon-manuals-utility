import { parse } from "node-html-parser";

export interface PartRow {
  /** Headings and row label, for example "325i, xi, 330i, xi, Right". May be empty. */
  detail: string;
  maker: string;
  oem: string;
  price: string;
  notes: string;
}

// Nearly every cell is plain text, and a real parse is slow over millions of them.
const cellText = (s: string) => (/[<&]/.test(s) ? parse(s).text : s).replace(/\s+/g, " ").trim();

export const normalizeOem = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

const EXCLUSIVE = [["front", "rear"], ["left", "right"], ["upper", "lower"], ["inner", "outer"], ["coupe", "sedan", "wagon", "hatchback", "convertible", "liftback"], ["with", "without"]];

/** "Rear" after a "Front" heading is that heading's sibling, not its child, so the heading (and anything under it) is dropped. */
export function headingsFor(heads: string[], label: string): string[] {
  const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]+/g) ?? []);
  const own = words(label);
  for (const group of EXCLUSIVE) {
    if (!group.some((w) => own.has(w))) continue;
    const clash = heads.findIndex((h) => {
      const has = words(h);
      return group.some((w) => has.has(w)) && !group.some((w) => has.has(w) && own.has(w));
    });
    if (clash >= 0) heads = heads.slice(0, clash);
  }
  return heads;
}

/**
 * Reads a "Parts Information" table. Rows are: a lone cell (heading), 5 cells (label + part), or 4 cells (another part under the
 * same label). Headings carry no nesting level, so only the run of headings directly above a part is kept.
 */
export function parsePartsTable(html: string): PartRow[] {
  const start = html.indexOf("parts-table");
  if (start < 0) return [];
  const rows: PartRow[] = [];
  let heads: string[] = [];
  let afterPart = false;
  let label = "";
  for (const chunk of html.slice(html.indexOf("</thead>", start) + 8).split("</table>")[0].split(/<\/?tr[^>]*>/i)) {
    const cells = [...chunk.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => cellText(m[1]));
    if (cells.length === 1) {
      if (afterPart) heads = [];
      afterPart = false;
      label = "";
      if (cells[0]) heads.push(cells[0]);
    } else if (cells.length === 4 || cells.length === 5) {
      if (cells.length === 5) label = cells.shift()!;
      const [maker, number, price, notes] = cells;
      const oem = normalizeOem(number);
      if (oem.length >= 4 && /\d/.test(oem)) rows.push({ detail: [...headingsFor(heads, label), label].filter(Boolean).join(", "), maker, oem, price, notes });
      afterPart = true;
    }
  }
  return rows;
}

const GENERIC = /^(Parts Information|Labor Times|Service and Repair|Testing and Inspection|Specifications|Remove & Replace|Locations|Diagrams|Description and Operation|Adjustments|Procedures|Removal|Installation|Removal and Replacement|(Mechanical|Electrical|Capacity|Fluid Type) Specifications)$/i;

/** The part or system a page is about: the last crumb that is not a generic section name. */
export function componentOf(crumbs: string[]): string {
  for (let i = crumbs.length - 1; i >= 0; i--) if (!GENERIC.test(crumbs[i])) return crumbs[i];
  return crumbs.at(-1) ?? "";
}
