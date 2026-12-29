import path from "node:path";

const env = process.env;
export const config = {
  /** Folder that contains lemon/ and charm/ */
  archiveDir: env.ARCHIVE_DIR ?? "",
  dataDir: path.resolve(/* turbopackIgnore: true */ env.DATA_DIR ?? "data"),
  llm: {
    /** "ollama", or "openai" for any OpenAI-compatible server */
    provider: env.LLM_PROVIDER === "openai" ? ("openai" as const) : ("ollama" as const),
    url: (env.LLM_URL ?? "http://127.0.0.1:11434").replace(/\/$/, ""),
    apiKey: env.LLM_API_KEY ?? "",
    chatModel: env.CHAT_MODEL ?? "qwen3.5:4b",
    /** Empty string turns embedding rerank off */
    embedModel: env.EMBED_MODEL ?? "qwen3-embedding:0.6b",
  },
  /** Optional. Free keys from developer.ebay.com turn on listings inside the app. */
  ebay: {
    id: env.EBAY_CLIENT_ID ?? "",
    secret: env.EBAY_CLIENT_SECRET ?? "",
    marketplace: env.EBAY_MARKETPLACE ?? "EBAY_US",
    url: (env.EBAY_API_URL ?? "https://api.ebay.com").replace(/\/$/, ""),
  },
};
