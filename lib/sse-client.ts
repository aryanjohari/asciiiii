export type SSEItem = { event: string; data: string };

/**
 * Parse a fetch body as newline-delimited SSE blocks (`event` + `data`).
 */
export async function* parseSSEStream(
  body: ReadableStream<Uint8Array> | null,
): AsyncGenerator<SSEItem> {
  if (!body) return;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (value) {
      buffer += decoder.decode(value, { stream: !done });
    }

    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const lines = raw.split("\n");
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      yield { event: eventName, data: dataLines.join("\n") };
    }

    if (done) break;
  }
}
