import { config } from "../config";

export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}
export interface Llm {
  chatModel: string;
  embedModel: string;
  chat(messages: Message[], opts: { maxTokens: number; signal?: AbortSignal }): AsyncGenerator<string>;
  embed(texts: string[], signal?: AbortSignal): Promise<Float32Array[]>;
  /** null when ready, otherwise what the user needs to do */
  problem(): Promise<string | null>;
}

export class LlmError extends Error {}

const CONTEXT = 8192;

async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const dec = new TextDecoder();
  let buf = "";
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true });
    const parts = buf.split("\n");
    buf = parts.pop()!;
    yield* parts.filter((l) => l.trim());
  }
  if (buf.trim()) yield buf;
}

async function request(url: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(config.llm.apiKey && { authorization: `Bearer ${config.llm.apiKey}` }) },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new LlmError(`Cannot reach the language model at ${config.llm.url}. Is it running?`);
  }
  if (!res.ok) throw new LlmError(`Language model error ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
}

async function modelProblem(url: string, names: (j: never) => string[], start: string, get: (m: string) => string) {
  const { chatModel, embedModel, apiKey } = config.llm;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000), headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {} });
    if (!res.ok) return `Language model server answered with error ${res.status}.`;
    const have = names((await res.json()) as never);
    const missing = [chatModel, embedModel].filter((m) => m && !have.includes(m) && !have.includes(`${m}:latest`));
    return missing.length ? get(missing.join(", ")) : null;
  } catch {
    return start;
  }
}

export function getLlm(): Llm {
  const { provider, url, chatModel, embedModel } = config.llm;
  if (provider === "ollama")
    return {
      chatModel,
      embedModel,
      async *chat(messages, { maxTokens, signal }) {
        const res = await request(
          `${url}/api/chat`,
          { model: chatModel, messages, stream: true, think: false, keep_alive: "30m",
            options: { temperature: 0, num_ctx: CONTEXT, num_predict: maxTokens } },
          signal,
        );
        for await (const l of lines(res.body!)) {
          const j = JSON.parse(l);
          if (j.error) throw new LlmError(j.error);
          if (j.message?.content) yield j.message.content;
        }
      },
      async embed(input, signal) {
        const res = await request(`${url}/api/embed`, { model: embedModel, input, truncate: true, keep_alive: "30m" }, signal);
        return ((await res.json()).embeddings as number[][]).map((v) => Float32Array.from(v));
      },
      problem: () =>
        modelProblem(`${url}/api/tags`, (j: { models: { name: string }[] }) => j.models.map((m) => m.name),
          "Ollama is not running.", (m) => `Ollama needs these models downloaded: ${m}.`),
    };
  return {
    chatModel,
    embedModel,
    async *chat(messages, { maxTokens, signal }) {
      const res = await request(`${url}/v1/chat/completions`, { model: chatModel, messages, stream: true, temperature: 0, max_tokens: maxTokens }, signal);
      for await (const l of lines(res.body!)) {
        if (!l.startsWith("data:")) continue;
        const d = l.slice(5).trim();
        if (d === "[DONE]") return;
        const text = JSON.parse(d).choices?.[0]?.delta?.content;
        if (text) yield text;
      }
    },
    async embed(input, signal) {
      const res = await request(`${url}/v1/embeddings`, { model: embedModel, input }, signal);
      return ((await res.json()).data as { index: number; embedding: number[] }[])
        .sort((a, b) => a.index - b.index)
        .map((d) => Float32Array.from(d.embedding));
    },
    problem: () =>
      modelProblem(`${url}/v1/models`, (j: { data: { id: string }[] }) => j.data.map((m) => m.id),
        `No language model server found at ${url}.`, (m) => `The language model server does not offer: ${m}.`),
  };
}
