import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { createChatHandler, toNodeHandler } from "../src/server.ts";

const KEY = "rzk_secretvalue";
const ID = "7b0c2f4e-5a1d-4c39-9a57-2f1e8b6d4a10";
type Seen = { url: string; method: string; headers: Record<string, string>; body: string };

function setup(reply: (seen: Seen) => Response | Promise<Response>, who: () => unknown = () => "Ann@Acme.com") {
  const seen: Seen[] = [];
  const handler = createChatHandler({
    apiKey: KEY, baseUrl: "https://api.test/", user: who as () => string,
    fetch: (async (url: string, init: RequestInit) => {
      const s = { url, method: init.method ?? "GET", headers: Object.fromEntries(new Headers(init.headers).entries()), body: String(init.body ?? "") };
      seen.push(s);
      return reply(s);
    }) as typeof fetch,
  });
  return { handler, seen };
}
const req = (path: string, init: RequestInit & { json?: unknown } = {}) =>
  new Request(`https://site.test/api/rz${path}`, {
    method: init.method ?? "GET",
    headers: { host: "site.test", ...(init.method === "POST" ? { "content-type": "application/json", "x-rezonnence-chat": "1" } : {}), ...(init.headers as Record<string, string>) },
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
  });
const ok = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const err = (status: number, detail: string) => new Response(JSON.stringify({ detail }), { status, headers: { "content-type": "application/json" } });
const leaks = async (res: Response) => { const t = JSON.stringify([...res.headers.entries()]) + (await res.clone().text().catch(() => "")); return t.includes(KEY); };

test("a handler needs a real key", () => {
  assert.throws(() => createChatHandler({ apiKey: "", user: () => "a@b.c" }));
  assert.throws(() => createChatHandler({ apiKey: "sk_live_x", user: () => "a@b.c" }));
});

test("the person comes from the site's own login, never from the browser", async () => {
  const { handler, seen } = setup(() => ok({ session_id: ID }));
  const res = await handler(req("/sessions", { method: "POST", json: { user_email: "boss@acme.com", email: "boss@acme.com" } }));
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(seen[0]!.body), { user_email: "ann@acme.com" });
  assert.equal(seen[0]!.headers.authorization, `Bearer ${KEY}`);
  assert.equal(seen[0]!.url, "https://api.test/v1/api/sessions");
  const list = await handler(req(`/sessions?user_email=boss@acme.com&limit=5&offset=zz`));
  assert.match(seen[1]!.url, /user_email=ann%40acme\.com/);
  assert.ok(!/boss/.test(seen[1]!.url) && /limit=5/.test(seen[1]!.url) && !/offset/.test(seen[1]!.url));
  assert.equal(list.status, 200);
});

test("nobody signed in is refused before anything is asked of Rezonnence", async () => {
  for (const who of [undefined, null, "", "   ", "not-an-email", { email: "" }]) {
    const { handler, seen } = setup(() => ok({}), () => who);
    assert.equal((await handler(req("/sessions"))).status, 401);
    assert.equal(seen.length, 0);
  }
  const { handler } = setup(() => ok({}), () => ({ email: "x@y.co" }));
  assert.equal((await handler(req("/sessions"))).status, 200);
  const broken = createChatHandler({ apiKey: KEY, user: () => { throw new Error("db down"); }, fetch: (async () => ok({})) as typeof fetch });
  assert.equal((await broken(req("/sessions"))).status, 500);
});

test("other sites cannot use a visitor's login", async () => {
  const { handler, seen } = setup(() => ok({ session_id: ID }));
  const post = (headers: Record<string, string>) => handler(new Request("https://site.test/api/rz/sessions", { method: "POST", headers: { host: "site.test", "content-type": "application/json", "x-rezonnence-chat": "1", ...headers }, body: "{}" }));
  assert.equal((await post({ origin: "https://evil.test" })).status, 403);
  assert.equal((await post({ "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await handler(req("/sessions", { headers: { "sec-fetch-site": "cross-site" } }))).status, 403);
  assert.equal((await post({ origin: "https://site.test" })).status, 200);
  // Without the marker header or a JSON body, a form post from elsewhere cannot get through either.
  assert.equal((await handler(new Request("https://site.test/api/rz/sessions", { method: "POST", headers: { host: "site.test", "content-type": "text/plain" }, body: "{}" }))).status, 400);
  assert.equal((await handler(new Request("https://site.test/api/rz/sessions", { method: "POST", headers: { host: "site.test", "content-type": "application/json" }, body: "{}" }))).status, 400);
  assert.equal(seen.length, 1);   // only the one from the site's own page reached Rezonnence
  const allow = createChatHandler({ apiKey: KEY, user: () => "a@b.co", allowedOrigins: ["https://app.site.test"], fetch: (async () => ok({})) as typeof fetch });
  const r = await allow(new Request("https://site.test/api/rz/sessions", { method: "POST", headers: { host: "site.test", origin: "https://app.site.test", "content-type": "application/json", "x-rezonnence-chat": "1" }, body: "{}" }));
  assert.equal(r.status, 200);
});

test("a reply streams straight through and the message is checked first", async () => {
  const sse = 'data: {"delta":"Hi"}\n\ndata: {"done":true,"message_id":3}\n\n';
  const { handler, seen } = setup(() => new Response(sse, { headers: { "content-type": "text/event-stream" } }));
  const res = await handler(req(`/sessions/${ID}/messages`, { method: "POST", json: { content: "hello", user_email: "x@y.co" } }));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type")!, /text\/event-stream/);
  assert.equal(res.headers.get("cache-control"), "no-cache, no-transform");
  assert.equal(await res.text(), sse);
  assert.deepEqual(JSON.parse(seen[0]!.body), { user_email: "ann@acme.com", content: "hello" });
  for (const bad of [{ content: "" }, { content: "  " }, { content: "x".repeat(4001) }, { content: 5 }, {}]) {
    assert.equal((await handler(req(`/sessions/${ID}/messages`, { method: "POST", json: bad }))).status, 422);
  }
  assert.equal((await handler(req(`/sessions/${ID}/messages`, { method: "POST", body: "{not json" }))).status, 400);
  assert.equal((await handler(req(`/sessions/${ID}/messages`, { method: "POST", body: JSON.stringify({ content: "x".repeat(20000) }) }))).status, 413);
  assert.equal(seen.length, 1);
});

test("history and files go to the right place with only the safe parameters", async () => {
  const { handler, seen } = setup((s) => (s.url.includes("/files/") ? ok({ url: "https://files.test/a?sig=1" }) : ok({ messages: [], more: false })));
  await handler(req(`/sessions/${ID}/messages?limit=10&before=55&evil=1&limit2=x`));
  assert.match(seen[0]!.url, /\/v1\/api\/sessions\/7b0c.*\/messages\?user_email=ann%40acme\.com&limit=10&before=55$/);
  const file = await handler(req(`/files/${ID}`));
  assert.equal(file.status, 302);
  assert.equal(file.headers.get("location"), "https://files.test/a?sig=1");
  assert.match(file.headers.get("cache-control")!, /no-store/);
  assert.match(seen[1]!.url, /\/v1\/api\/files\/7b0c.*\?user_email=ann%40acme\.com$/);
});

test("a link that is not https is never redirected to", async () => {
  for (const url of ["javascript:alert(1)", "http://evil.test/x", "//evil.test", ""]) {
    const { handler } = setup(() => ok({ url }));
    assert.equal((await handler(req(`/files/${ID}`))).status, 404, url);
  }
});

test("only our own routes, ids and methods are served", async () => {
  const { handler, seen } = setup(() => ok({}));
  for (const path of ["/", "/other", "/sessions/not-an-id/messages", "/sessions/../x/messages", `/sessions/${ID}`, `/files/${"a".repeat(36)}/x`, `/files/..%2F..%2Fadmin`]) {
    assert.equal((await handler(req(path))).status, 404, path);
  }
  assert.equal((await handler(req("/sessions", { method: "DELETE" }))).status, 405);
  assert.equal((await handler(req("/sessions", { method: "PUT" }))).status, 405);
  assert.equal(seen.length, 0);
  assert.equal((await handler(req("/sessions/")).then((r) => r.status)), 200);   // a trailing slash is fine
});

test("what goes wrong is said plainly and never shows the key or Rezonnence's internals", async () => {
  const cases: [number, string, number, RegExp][] = [
    [401, "That API key is not valid.", 502, /not set up correctly/],
    [403, "API keys work only with executive agents.", 502, /not set up correctly/],
    [403, "That email is not on this agent's access list. Add it under Add users…", 403, /do not have access/],
    [404, "There is no such session for this person.", 404, /no such session/],
    [409, "The agent is still answering the last message of this session. Wait for it to finish.", 409, /still answering/],
    [429, "Too many requests. Please wait a moment and try again.", 429, /Too many/],
    [503, "This agent is offline.", 503, /offline/],
    [500, `Traceback ... ${KEY} ...`, 502, /could not be reached/],
  ];
  for (const [from, detail, status, say] of cases) {
    const { handler } = setup(() => err(from, detail));
    const res = await handler(req(`/sessions/${ID}/messages`));
    const body = await res.clone().text();
    assert.equal(res.status, status, `${from} ${detail}`);
    assert.match(body, say);
    assert.ok(!(await leaks(res)) && !/Traceback|access list/.test(from === 403 && status === 403 ? "" : body));
  }
});

test("a down or slow Rezonnence is a clean error", async () => {
  const down = createChatHandler({ apiKey: KEY, user: () => "a@b.co", fetch: (async () => { throw new TypeError("fetch failed: ECONNREFUSED " + KEY); }) as typeof fetch });
  const res = await down(req("/sessions"));
  assert.equal(res.status, 502);
  assert.ok(!(await leaks(res)));
  const slow = createChatHandler({ apiKey: KEY, user: () => "a@b.co", fetch: (async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); }) as typeof fetch });
  assert.equal((await slow(req("/sessions"))).status, 504);
});

test("the node adapter streams through a real server", async () => {
  // A stand-in Rezonnence that streams two events a moment apart.
  const upstream = createServer((rq, rs) => {
    assert.equal(rq.headers.authorization, `Bearer ${KEY}`);
    rs.writeHead(200, { "content-type": "text/event-stream" });
    rs.write('data: {"delta":"one "}\n\n');
    setTimeout(() => rs.end('data: {"delta":"two"}\n\ndata: {"done":true,"message_id":9}\n\n'), 60);
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  const handler = createChatHandler({ apiKey: KEY, baseUrl: `http://127.0.0.1:${(upstream.address() as { port: number }).port}`, user: () => "ann@acme.com" });
  const mine = createServer(toNodeHandler(handler));
  await new Promise<void>((r) => mine.listen(0, "127.0.0.1", r));
  const port = (mine.address() as { port: number }).port;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/rz/sessions/${ID}/messages`, { method: "POST", headers: { "content-type": "application/json", "x-rezonnence-chat": "1" }, body: JSON.stringify({ content: "hi" }) });
    assert.equal(res.status, 200);
    const chunks: string[] = [];
    for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) chunks.push(new TextDecoder().decode(c));
    assert.ok(chunks.length >= 2, "arrived in pieces, not all at the end");
    assert.match(chunks.join(""), /one .*two.*"done":true/s);
    const big = await fetch(`http://127.0.0.1:${port}/api/rz/sessions/${ID}/messages`, { method: "POST", headers: { "content-type": "application/json", "x-rezonnence-chat": "1" }, body: JSON.stringify({ content: "x".repeat(40000) }) });
    assert.equal(big.status, 413);
  } finally {
    mine.close(); upstream.close(); mine.closeAllConnections?.(); upstream.closeAllConnections?.();
  }
});

test("the agent's profile is relayed, to signed-in people only, read-only", async () => {
  const profile = { handle: "acme", name: "Acme", description: "d", bio: "b", avatar_url: null };
  const { handler, seen } = setup(() => ok(profile));
  const res = await handler(req("/agent"));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), profile);
  assert.equal(seen[0]!.url, "https://api.test/v1/api/agent");
  assert.equal(seen[0]!.headers.authorization, `Bearer ${KEY}`);
  assert.equal((await handler(req("/agent", { method: "POST", json: {} }))).status, 405);
  const none = setup(() => ok(profile), () => null);
  assert.equal((await none.handler(req("/agent"))).status, 401);
  assert.equal(none.seen.length, 0);
  assert.equal((await handler(req("/agent", { headers: { "sec-fetch-site": "cross-site" } }))).status, 403);
});
