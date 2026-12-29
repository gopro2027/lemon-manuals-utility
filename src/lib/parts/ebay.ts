import { config } from "../config";

export interface EbayItem { title: string; price: string; condition: string; url: string; image: string }

let token: { value: string; until: number } | null = null;
export const ebayReady = () => !!(config.ebay.id && config.ebay.secret);

async function accessToken(): Promise<string> {
  if (token && token.until > Date.now()) return token.value;
  const res = await fetch(`${config.ebay.url}/identity/v1/oauth2/token`, {
    method: "POST",
    signal: AbortSignal.timeout(10_000),
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${Buffer.from(`${config.ebay.id}:${config.ebay.secret}`).toString("base64")}`,
    },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
  });
  if (!res.ok) throw new Error(`eBay did not accept the keys in .env.local (error ${res.status}).`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
  return token.value;
}

/** Listings for a part number through eBay's official Browse API. Sends only the part number. */
export async function ebaySearch(oem: string): Promise<EbayItem[]> {
  const res = await fetch(`${config.ebay.url}/buy/browse/v1/item_summary/search?${new URLSearchParams({ q: oem, category_ids: "6030", limit: "8" })}`, {
    signal: AbortSignal.timeout(10_000),
    headers: { authorization: `Bearer ${await accessToken()}`, "x-ebay-c-marketplace-id": config.ebay.marketplace },
  });
  if (!res.ok) throw new Error(`eBay search failed (error ${res.status}).`);
  const { itemSummaries = [] } = (await res.json()) as {
    itemSummaries?: { title: string; price?: { value: string; currency: string }; condition?: string; itemWebUrl: string; image?: { imageUrl: string } }[];
  };
  return itemSummaries
    .filter((i) => /^https:\/\/([a-z0-9-]+\.)*ebay\.(com?\.[a-z]{2}|[a-z]{2,3})\//.test(i.itemWebUrl))
    .map((i) => ({ title: i.title, price: i.price ? `${i.price.value} ${i.price.currency}` : "", condition: i.condition ?? "", url: i.itemWebUrl, image: i.image?.imageUrl ?? "" }));
}
