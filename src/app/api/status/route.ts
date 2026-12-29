import { connection } from "next/server";
import { appDb } from "@/lib/db";
import { getLlm } from "@/lib/llm/llm";

export async function GET() {
  await connection();
  const vehicles = appDb().prepare("SELECT count(*) FROM vehicle").pluck().get() as number;
  return Response.json({ vehicles, llm: await getLlm().problem(), model: getLlm().chatModel });
}
