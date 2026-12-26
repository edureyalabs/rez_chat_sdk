import assert from "node:assert/strict";
import { test } from "node:test";
import { readEvents, Reply } from "../src/stream.ts";
import type { StreamEvent } from "../src/types.ts";

const body = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({ start(c) { for (const x of chunks) c.enqueue(new TextEncoder().encode(x)); c.close(); } });
const all = async (b: ReadableStream<Uint8Array>) => { const out: StreamEvent[] = []; for await (const e of readEvents(b)) out.push(e); return out; };

test("events are read whole however the bytes arrive", async () => {
  const text = 'data: {"delta":"Hel"}\n\ndata: {"delta":"lo é"}\n\ndata: {"done":true,"message_id":7}\n\n';
  const bytes = new TextEncoder().encode(text);
  const split = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.slice(i, i + 3)); c.close(); } });
  assert.deepEqual(await all(split), [{ delta: "Hel" }, { delta: "lo é" }, { done: true, message_id: 7 }]);
});

test("comments, CRLF, junk and a last event with no blank line after it", async () => {
  const events = await all(body(": ping\n\n", 'data: {"status":"Working…"}\r\n\r\n', "data: not json\n\n", 'data: {"delta":"x"}'));
  assert.deepEqual(events, [{ status: "Working…" }, { delta: "x" }]);
});

test("a reply is built from its events, with words taken back", () => {
  const r = new Reply();
  for (const e of [
    { user_message: 4 }, { status: "Looking…" }, { delta: "Sure, let me check. " }, { retract: "Sure, let me check. " },
    { delta: "Here it is " }, { block: { type: "html", html: "<p>x</p>" } }, { delta: "⟦block:0⟧" }, { done: true as const, message_id: 5 },
  ] satisfies StreamEvent[]) r.apply(e);
  assert.equal(r.text, "Here it is ⟦block:0⟧");
  assert.equal(r.cards.length, 1);
  assert.equal(r.userMessage, 4); assert.equal(r.messageId, 5); assert.ok(r.done); assert.equal(r.status, "");
});
