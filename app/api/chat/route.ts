import {
  getChatBackend,
  streamCliNotImplemented,
  streamMockChat,
} from "@/lib/chat-backend";

export const runtime = "nodejs";

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
} as const;

type Body = { message?: string };

export async function POST(request: Request) {
  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    // ignore invalid JSON
  }

  const message = typeof body.message === "string" ? body.message : "";
  const backend = getChatBackend();

  const stream =
    backend === "cli" ? streamCliNotImplemented() : streamMockChat(message);

  return new Response(stream, { headers: SSE_HEADERS });
}
