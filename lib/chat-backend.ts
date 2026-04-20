export type ChatBackendMode = "mock" | "cli";

export function getChatBackend(): ChatBackendMode {
  const v = process.env.CHAT_BACKEND;
  if (v === "cli") return "cli";
  return "mock";
}

function sse(event: string, data: string): Uint8Array {
  const encoder = new TextEncoder();
  const payload = data.includes("\n")
    ? data
        .split("\n")
        .map((line) => `data: ${line}`)
        .join("\n") + "\n"
    : `data: ${data}\n`;
  return encoder.encode(`event: ${event}\n${payload}\n`);
}

/** Mock stream: tokenized words with small delays (simulates CLI stdout). */
export function streamMockChat(userMessage: string): ReadableStream<Uint8Array> {
  const header = `// mock stream · CHAT_BACKEND=mock · ${userMessage.length} chars\n`;
  const echo =
    userMessage.trim().length > 0
      ? `\n> you: ${userMessage.trim().slice(0, 400)}${userMessage.length > 400 ? "…" : ""}\n`
      : "\n> (empty)\n";
  const filler =
    "The quick brown fox jumps over the lazy dog. " +
    "Stream tokens arrive like stdout chunks. " +
    "Replace streamMockChat with a real CLI adapter when ready.";
  const text = header + echo + "\n" + filler;
  const tokens = text.split(/(\s+)/).filter((t) => t.length > 0);

  return new ReadableStream({
    async start(controller) {
      /* Slow token cadence (~human reading pace) — eases UI + future real streams */
      for (const token of tokens) {
        const line = JSON.stringify(token);
        controller.enqueue(sse("token", line));
        await new Promise((r) => setTimeout(r, 520 + Math.random() * 380));
      }
      controller.enqueue(sse("done", "{}"));
      controller.close();
    },
  });
}

/** Placeholder when CHAT_BACKEND=cli until wired to a real process/bridge. */
export function streamCliNotImplemented(): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      const err = JSON.stringify({
        code: "CLI_NOT_IMPLEMENTED",
        message:
          "Set CHAT_BACKEND=mock for development, or implement the CLI adapter in lib/chat-backend.ts.",
      });
      controller.enqueue(sse("error", err));
      controller.enqueue(sse("done", "{}"));
      controller.close();
    },
  });
}
