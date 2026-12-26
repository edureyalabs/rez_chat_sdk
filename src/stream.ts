import type { Card, StreamEvent } from "./types.ts";

/** Splits a server-sent-events body into its events. Comment lines (": ping") and anything that is not JSON are skipped. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = done ? "" : (parts.pop() ?? "");
      for (const part of done ? [...parts, buffer] : parts) {
        const data = part
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).replace(/^ /, ""))
          .join("\n");
        if (!data) continue;
        try {
          yield JSON.parse(data) as StreamEvent;
        } catch {
          /* not for us */
        }
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

/** The reply as it grows: feed it each event and read `text`, `cards` and `status`. */
export class Reply {
  text = "";
  cards: Card[] = [];
  status = "";
  done = false;
  error = "";
  userMessage: number | null = null;
  messageId: number | null = null;

  apply(event: StreamEvent): void {
    if ("delta" in event) {
      this.text += event.delta;
      this.status = "";
    } else if ("block" in event) {
      this.cards.push(event.block);
    } else if ("retract" in event) {
      if (this.text.endsWith(event.retract)) this.text = this.text.slice(0, this.text.length - event.retract.length);
    } else if ("status" in event) {
      this.status = event.status;
    } else if ("user_message" in event) {
      this.userMessage = event.user_message;
    } else if ("done" in event) {
      this.done = true;
      this.status = "";
      this.messageId = event.message_id;
    } else if ("error" in event) {
      this.error = event.error;
      this.status = "";
    }
  }
}
