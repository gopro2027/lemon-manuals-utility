export interface SiteLink { site: string; url: string; hint: string }

/** Amayama files parts under the parent brand. Only Japanese makes are listed there. */
const AMAYAMA: Record<string, string> = {
  toyota: "toyota", lexus: "toyota", scion: "toyota", nissan: "nissan", infiniti: "nissan", honda: "honda", acura: "honda",
  mazda: "mazda", subaru: "subaru", mitsubishi: "mitsubishi", suzuki: "suzuki",
};

/** Plain links, opened by the user. The app never fetches these sites. */
export function siteLinks(oem: string, make = ""): SiteLink[] {
  const n = encodeURIComponent(oem);
  const japan = AMAYAMA[make.toLowerCase()];
  return [
    { site: "RockAuto", url: `https://www.rockauto.com/en/partsearch/?partnum=${n}`, hint: "Aftermarket parts that replace this number" },
    { site: "eBay Motors", url: `https://www.ebay.com/sch/6030/i.html?_nkw=${n}`, hint: "New, used and old stock" },
    { site: "PartSouq", url: `https://partsouq.com/en/search/all?q=${n}`, hint: "Genuine parts and substitutes" },
    ...(japan ? [{ site: "Amayama", url: `https://www.amayama.com/en/part/${japan}/${n}`, hint: "Genuine parts from Japan" }] : []),
  ];
}
