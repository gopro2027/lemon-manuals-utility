/** Nicknames for makes. Values are the archive's make names. */
export const MAKE_ALIASES: Record<string, string> = {
  chevy: "Chevrolet", vw: "Volkswagen", mercedes: "Mercedes Benz", benz: "Mercedes Benz", merc: "Mercedes Benz",
  nissan: "Nissan-Datsun", datsun: "Nissan-Datsun", dodge: "Dodge and Ram", ram: "Dodge and Ram",
  landrover: "Land Rover", olds: "Oldsmobile", amc: "American Motors", caddy: "Cadillac", bimmer: "BMW", subie: "Subaru",
};

export interface ChassisAlias {
  make: string;
  /** Must match the archive's model name */
  model: RegExp;
  years: [number, number];
  /** Extra words that help pick the right variant */
  hints?: string;
}

/**
 * Chassis codes that owners use but the archive's names do not contain. US/Canada model years.
 * Codes the archive already includes (such as BMW "E30") do not need an entry.
 */
export const CHASSIS: Record<string, ChassisAlias> = {
  ae82: { make: "Toyota", model: /^corolla/i, years: [1984, 1988], hints: "fwd" },
  ae86: { make: "Toyota", model: /^corolla/i, years: [1984, 1987], hints: "rwd" },
  ae92: { make: "Toyota", model: /^corolla/i, years: [1988, 1992] },
  ae95: { make: "Toyota", model: /^corolla/i, years: [1988, 1992], hints: "wagon 4wd" },
  aw11: { make: "Toyota", model: /^mr2/i, years: [1985, 1989] },
  sw20: { make: "Toyota", model: /^mr2/i, years: [1991, 1995] },
  jza80: { make: "Toyota", model: /^supra/i, years: [1993, 1998] },
  s13: { make: "Nissan-Datsun", model: /^240sx/i, years: [1989, 1994] },
  s14: { make: "Nissan-Datsun", model: /^240sx/i, years: [1995, 1998] },
  z32: { make: "Nissan-Datsun", model: /^300zx/i, years: [1990, 1996] },
  fc3s: { make: "Mazda", model: /^rx-?7/i, years: [1986, 1991] },
  fd3s: { make: "Mazda", model: /^rx-?7/i, years: [1993, 1995] },
};

/** Models whose name is also an ordinary word. They only count when a make or year is given. */
export const COMMON_WORD_MODELS = new Set(
  ("spark bolt fit focus edge charger volt escape golf ram sport van pickup truck escort sonic pilot element probe neon " +
    "colt sprint metro spectrum dart shadow cooper insight aspire contour fusion flex transit express mark leaf cube soul " +
    "rio ion relay sky stealth prowler avenger wagon sedan coupe base standard air clutch series").split(" "),
);
