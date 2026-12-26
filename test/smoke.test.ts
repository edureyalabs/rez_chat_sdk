import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
// @ts-expect-error a plain script
import { smoke } from "../scripts/smoke.mjs";

const ID = "7b0c2f4e-5a1d-4c39-9a57-2f1e8b6d4a10";

function api(options: { breakRead?: boolean } = {}) {
  const msgs: unknown[] = [];
  return createServer(async (rq, rs) => {
    const url = new URL(rq.url!, "http://x");
    const body = await new Promise<string>((r) => { let b = ""; rq.on("data", (c) => (b += c)); rq.on("end", () => r(b)); });
    const json = (o: unknown, st = 200) => { rs.writeHead(st, { "content-type": "application/json" }); rs.end(JSON.stringify(o)); };
    if (url.pathname === "/v1/api/guide") return rs.end("# the guide for an executive agent");
    if (rq.headers.authorization !== "Bearer rzk_good") return json({ detail: "no" }, 401);
    if (url.pathname === "/v1/api/agent") return json({ handle: "acme", name: "Acme", description: "", bio: "", avatar_url: null });
    if (url.pathname === "/v1/api/sessions" && rq.method === "POST") return json({ session_id: ID });
    if (url.pathname === "/v1/api/sessions") return json({ sessions: [{ session_id: ID }], more: false });
    if (url.pathname.endsWith("/messages") && rq.method === "GET") {
      if (url.searchParams.get("user_email") === "other@x.co") return json({ detail: "none" }, 404);
      return json({ messages: options.breakRead ? [] : [{ role: "user" }, { role: "assistant" }], more: false });
    }
    rs.writeHead(200, { "content-type": "text/event-stream" });
    const chart = /chart/.test(body);
    rs.write(`data: ${JSON.stringify({ delta: "Ready." })}\n\n`);
    if (chart) rs.write(`data: ${JSON.stringify({ block: { type: "html", html: "<svg></svg>" } })}\n\n`);
    rs.end(`data: ${JSON.stringify({ done: true, message_id: msgs.push(1) })}\n\n`);
  });
}
const listen = (s: ReturnType<typeof createServer>) => new Promise<string>((r) => s.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${(s.address() as { port: number }).port}`)));

test("the smoke script passes against a healthy API and says what it checked", async () => {
  const s = api(); const base = await listen(s);
  const lines: string[] = [];
  const r = await smoke({ base, key: "rzk_good", email: "a@x.co", otherEmail: "other@x.co", chart: true, log: (l: string) => lines.push(l) });
  s.close();
  assert.equal(r.ok, true);
  assert.equal(r.results.length, 9);
  assert.match(lines.join("\n"), /All 9 checks passed/);
});

test("it fails loudly and names the step when something is wrong", async () => {
  const s = api({ breakRead: true }); const base = await listen(s);
  const lines: string[] = [];
  const r = await smoke({ base, key: "rzk_good", email: "a@x.co", log: (l: string) => lines.push(l) });
  s.close();
  assert.equal(r.ok, false);
  assert.match(lines.join("\n"), /FAIL {2}the chat is read back/);
  const bad = api(); const b2 = await listen(bad);
  const r2 = await smoke({ base: b2, key: "rzk_wrong", email: "a@x.co", log: () => {} });
  bad.close();
  assert.equal(r2.ok, false);
});

test("it needs a key and an email before it does anything", async () => {
  await assert.rejects(() => smoke({ email: "a@x.co" }), /API key/);
  await assert.rejects(() => smoke({ key: "rzk_x" }), /SMOKE_EMAIL/);
});
