import { connection } from "next/server";
import { dispatch } from "@/server/api";
import { readyRoom } from "@/server/hub";

export const maxDuration = 300;

async function handle(request: Request): Promise<Response> {
  await connection();
  const room = await readyRoom();
  return (await dispatch(request, room)) ?? new Response("Not found", { status: 404 });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
