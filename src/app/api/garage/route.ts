import { connection } from "next/server";
import { appDb } from "@/lib/db";
import { garageList, garageRemove } from "@/lib/vehicles/resolver";

export async function GET() {
  await connection();
  return Response.json(garageList(appDb()));
}

export async function DELETE(request: Request) {
  garageRemove(appDb(), Number(new URL(request.url).searchParams.get("v")));
  return Response.json(garageList(appDb()));
}
