import { archive } from "@/lib/archive/archive";
import { imageType } from "@/lib/archive/html";
import { MissingBlockError } from "@/lib/archive/mtbl";

const placeholder = (text: string) =>
  new Response(
    `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="90"><rect width="100%" height="100%" fill="#e3e9ed"/><text x="50%" y="50%" font-family="sans-serif" font-size="15" fill="#41535f" text-anchor="middle" dominant-baseline="middle">${text}</text></svg>`,
    { headers: { "content-type": "image/svg+xml", "cache-control": "no-store" } },
  );

export async function GET(request: Request) {
  const src = new URL(request.url).searchParams.get("src") ?? "";
  try {
    const bytes = archive().image(src);
    if (!bytes) return placeholder("Image is missing from the archive");
    const type = imageType(bytes);
    if (!type) return placeholder("Image format is not supported");
    return new Response(new Uint8Array(bytes), {
      headers: { "content-type": type, "x-content-type-options": "nosniff", "cache-control": "private, max-age=86400" },
    });
  } catch (e) {
    if (e instanceof MissingBlockError) return placeholder("Image is not downloaded yet");
    throw e;
  }
}
