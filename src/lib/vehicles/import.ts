import type { Db } from "../db";
import type { DbName } from "../archive/archive";

export interface IndexVehicle {
  make: string;
  databaseMake?: string;
  years: string[];
  model: string;
  engine: string | null;
  uriPath: string;
  rootUriTable?: string;
  rootLinkTable?: string;
}

/** Safe to run again: existing vehicles keep their ids, so the garage survives. */
export function importVehicles(db: Db, name: DbName, vehicles: IndexVehicle[]): number {
  const add = db.prepare(`
    INSERT INTO vehicle(db, make, year, model, engine, uri, db_make, root_uri, root_link)
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(db, uri, year) DO UPDATE SET root_uri = excluded.root_uri, root_link = excluded.root_link`);
  let n = 0;
  db.transaction(() => {
    for (const v of vehicles)
      for (const y of v.years) {
        add.run(name, v.make, Number(y), v.model, v.engine ?? "", v.uriPath, v.databaseMake ?? v.make,
          v.rootUriTable ?? null, v.rootLinkTable ?? null);
        n++;
      }
  })();
  return n;
}
