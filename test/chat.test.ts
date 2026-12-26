import assert from "node:assert/strict";
import { test } from "node:test";
import { mountChat } from "../src/chat.ts";
import { browser } from "./dom.ts";

const dom = browser();
const doc = dom.window.document;
const ID = "7b0c2f4e-5a1d-4c39-9a57-2f1e8b6d4a10";
const sse = (...events: unknown[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 3000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await tick(10); assert.ok(f(), "timed out waiting"); };

function run(routes: (url: string, init: RequestInit) => Response | Promise<Response>, opts: Record<string, unknown> = {}) {
  const box = doc.createElement("div");
  doc.body.append(box);
  const calls: { url: string; method: string; body: string; headers: Record<string, string> }[] = [];
  const chat = mountChat(box, {
    endpoint: "/api/rz", agent: false, ...opts,
    fetch: (async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? "GET", body: String(init.body ?? ""), headers: Object.fromEntries(new Headers(init.headers).entries()) });
      return routes(url, init);
    }) as typeof fetch,
  });
  const root = box.firstElementChild!.shadowRoot!;
  const q = <T extends Element>(s: string) => root.querySelector(s) as T;
  const send = (text: string) => { q<HTMLTextAreaElement>("textarea").value = text; q<HTMLFormElement>("form").requestSubmit(); };
  return { chat, calls, q, root, send, box };
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const stream = (...events: unknown[]) => new Response(sse(...events), { headers: { "content-type": "text/event-stream" } });

test("a chat starts empty and creates its session only when the person writes", async () => {
  const { calls, q, send, root } = run((url, init) => {
    if (url.endsWith("/sessions") && init.method === "POST") return json({ session_id: ID, started_at: "x" });
    return stream({ user_message: 1 }, { status: "Checking…" }, { delta: "Hello **there**" }, { done: true, message_id: 2 });
  });
  assert.equal(calls.length, 0);
  assert.match(q(".rz-empty").textContent ?? "", /get started/);
  send("  hi  ");
  await until(() => !q<HTMLButtonElement>(".rz-send").disabled && root.querySelectorAll(".rz-msg").length === 2);
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), ["POST /api/rz/sessions", `POST /api/rz/sessions/${ID}/messages`]);
  assert.deepEqual(JSON.parse(calls[1]!.body), { content: "hi" });          // trimmed; nothing about who is talking
  assert.equal(calls[1]!.headers["x-rezonnence-chat"], "1");
  assert.equal(q(".rz-assistant strong").textContent, "there");
  assert.equal(q(".rz-user .rz-bubble").textContent, "hi");
});

test("cards appear when the reply is complete, where the text placed them", async () => {
  const { q, send, root } = run((url, init) => {
    if (init.method === "POST" && url.endsWith("/sessions")) return json({ session_id: ID, started_at: "x" });
    return stream({ user_message: 1 }, { delta: "Here is the chart." }, { block: { type: "html", title: "Sales", html: "<p>x</p>" } }, { delta: "⟦block:0⟧" },
      { block: { type: "files", files: [{ id: "f9", name: "r.pdf", mime: "application/pdf", size: 4096 }] } }, { delta: "⟦block:1⟧" }, { done: true, message_id: 5 });
  });
  send("chart");
  await until(() => root.querySelector(".rz-page") !== null && root.querySelector(".rz-files") !== null);
  assert.ok(!(q(".rz-assistant").textContent ?? "").includes("⟦"), "no marker is ever shown");
  assert.equal(q(".rz-frame").getAttribute("sandbox"), "allow-scripts");
  assert.equal(q<HTMLAnchorElement>(".rz-files a").getAttribute("href"), "/api/rz/files/f9");
});

test("an earlier chat opens with its history, oldest first, and can load older messages", async () => {
  const page = (before: number | null) => before
    ? json({ messages: [{ id: 1, role: "user", content: "first", blocks: [] }], more: false })
    : json({ messages: [{ id: 2, role: "assistant", content: "second", blocks: [] }, { id: 3, role: "user", content: "third", blocks: [] }], more: true });
  const { q, root, calls } = run((url) => page(/before=(\d+)/.exec(url)?.[1] ? 2 : null), { sessionId: ID });
  await until(() => root.querySelectorAll(".rz-msg").length === 2);
  assert.match(calls[0]!.url, new RegExp(`/api/rz/sessions/${ID}/messages\\?limit=30`));
  const more = [...root.querySelectorAll("button")].find((b) => /earlier/i.test(b.textContent ?? ""))!;
  more.click();
  await until(() => root.querySelectorAll(".rz-msg").length === 3);
  assert.deepEqual([...root.querySelectorAll(".rz-bubble")].map((b) => b.textContent), ["first", "second", "third"]);
  assert.ok(q(".rz-log"));
});

test("a refused message says why, keeps nothing that never arrived, and can be tried again", async () => {
  let n = 0;
  const { q, send, root, calls } = run((url, init) => {
    if (init.method === "POST" && url.endsWith("/sessions")) return json({ session_id: ID, started_at: "x" });
    return ++n === 1 ? json({ detail: "The agent is still answering the last message of this session. Wait for it to finish." }, 409) : stream({ user_message: 1 }, { delta: "Done." }, { done: true, message_id: 2 });
  });
  send("hello");
  await until(() => !q<HTMLElement>(".rz-error").hidden);
  assert.match(q(".rz-error").textContent ?? "", /still answering/);
  assert.equal(root.querySelectorAll(".rz-user").length, 0);
  [...root.querySelectorAll<HTMLButtonElement>(".rz-error button")].find((b) => /again/i.test(b.textContent ?? ""))!.click();
  await until(() => root.querySelectorAll(".rz-assistant").length === 1);
  assert.ok(q<HTMLElement>(".rz-error").hidden);
  assert.equal(calls.filter((c) => c.url.includes("/messages")).length, 2);
});

test("a lost connection mid-reply is recovered from the saved chat", { timeout: 15000 }, async () => {
  let reads = 0;
  const { q, send, root } = run((url, init) => {
    if (init.method === "POST" && url.endsWith("/sessions")) return json({ session_id: ID, started_at: "x" });
    if (init.method === "POST") {
      // The user's message arrived, then the connection died.
      const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode(sse({ user_message: 10 }, { delta: "Par" }))); setTimeout(() => c.error(new Error("reset")), 10); } });
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    }
    reads++;
    return json({ messages: [{ id: 10, role: "user", content: "q", blocks: [] }, { id: 11, role: "assistant", content: "The whole answer", blocks: [] }], more: false });
  });
  send("q");
  await until(() => (q(".rz-status").textContent ?? "").includes("Reconnecting"), 5000);
  await until(() => (q(".rz-assistant .rz-bubble")?.textContent ?? "") === "The whole answer", 8000);
  assert.ok(reads >= 1);
  assert.ok(!q<HTMLButtonElement>(".rz-send").disabled);
  assert.ok(q<HTMLElement>(".rz-error").hidden);
});

test("earlier chats are listed and one can be opened; a new chat starts clean", async () => {
  const { q, root, calls } = run((url) => url.includes("/messages")
    ? json({ messages: [{ id: 1, role: "assistant", content: "old reply", blocks: [] }], more: false })
    : json({ sessions: [{ session_id: ID, title: "Leave policy", started_at: "2026-12-01T10:00:00Z", last_at: "2026-12-01T10:05:00Z", message_count: 2 }], more: false }));
  [...root.querySelectorAll<HTMLButtonElement>(".rz-head button")].find((b) => b.textContent === "Chats")!.click();
  await until(() => root.querySelector(".rz-row") !== null);
  assert.equal(q(".rz-row b").textContent, "Leave policy");
  q<HTMLButtonElement>(".rz-row").click();
  await until(() => (q(".rz-assistant .rz-bubble")?.textContent ?? "") === "old reply");
  assert.equal(root.querySelector(".rz-panel"), null);
  [...root.querySelectorAll<HTMLButtonElement>(".rz-head button")].find((b) => b.textContent === "New chat")!.click();
  assert.equal(root.querySelectorAll(".rz-msg").length, 0);
  assert.ok(calls.length >= 2);
});

test("it can be themed, hidden of its chat list, and removed cleanly", () => {
  const { chat, box, root } = run(() => json({}), { sessions: false, title: "Ask Acme", colorScheme: "dark", theme: { accent: "#ff6600", radius: "4px" } });
  const host = box.firstElementChild as HTMLElement;
  assert.equal(host.style.getPropertyValue("--rz-accent"), "#ff6600");
  assert.equal(host.getAttribute("data-scheme"), "dark");
  assert.equal(root.querySelector(".rz-title")!.textContent, "Ask Acme");
  assert.equal([...root.querySelectorAll("button")].filter((b) => /Chats|New chat/.test(b.textContent ?? "")).length, 0);
  chat.destroy();
  assert.equal(box.childElementCount, 0);
});

test("enter sends, shift+enter does not, and a long message is cut to the limit", async () => {
  const { send, q, calls, root } = run((url, init) => init.method === "POST" && url.endsWith("/sessions") ? json({ session_id: ID, started_at: "x" }) : stream({ user_message: 1 }, { delta: "ok" }, { done: true, message_id: 2 }));
  const ta = q<HTMLTextAreaElement>("textarea");
  ta.value = "a";
  ta.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true }));
  await tick(30);
  assert.equal(calls.length, 0);
  send("x".repeat(5000));
  await until(() => root.querySelectorAll(".rz-assistant").length === 1);
  assert.equal(JSON.parse(calls.at(-1)!.body).content.length, 4000);
});

test("coming back, a chat can reopen the person's latest session by itself", async () => {
  const { root, calls } = run((url) => url.includes("/messages")
    ? json({ messages: [{ id: 7, role: "assistant", content: "where we left off", blocks: [] }], more: false })
    : json({ sessions: [{ session_id: ID, title: "Q3", started_at: "x", last_at: "2026-12-01T10:00:00Z", message_count: 2 }], more: false }), { startWith: "latest" });
  await until(() => root.querySelector(".rz-assistant .rz-bubble")?.textContent === "where we left off");
  assert.match(calls[0]!.url, /\/sessions\?limit=1$/);
  assert.match(calls[1]!.url, new RegExp(`/sessions/${ID}/messages`));
});

test("with no earlier chat, startWith latest simply starts an empty one", async () => {
  const { q, calls } = run(() => json({ sessions: [], more: false }), { startWith: "latest" });
  await until(() => calls.length === 1);
  await tick(30);
  assert.match(q(".rz-empty").textContent ?? "", /get started/);
});

const PROFILE = { handle: "acme", name: "Acme Assistant", description: "Your HR helper", bio: "I answer questions about leave and payroll.", avatar_url: "https://img.test/a.webp" };

test("the agent's own name, picture and description fill the top bar, and it introduces itself in an empty chat", async () => {
  const seen: unknown[] = [];
  const { q, root, calls } = run((url) => (url.endsWith("/agent") ? json(PROFILE) : json({})), { agent: true, onAgent: (a: unknown) => seen.push(a) });
  await until(() => seen.length === 1);
  assert.equal(calls[0]!.url, "/api/rz/agent");
  assert.equal(q(".rz-title").textContent, "Acme Assistant");
  assert.equal(q(".rz-subtitle").textContent, "Your HR helper");
  assert.equal(q<HTMLImageElement>(".rz-head .rz-avatar").getAttribute("src"), "https://img.test/a.webp");
  assert.equal(q<HTMLElement>(".rz-head .rz-avatar").hidden, false);
  assert.equal(q(".rz-empty strong").textContent, "Acme Assistant");
  assert.match(q(".rz-empty").textContent ?? "", /leave and payroll/);
  assert.equal(root.querySelector(".rz-empty img")?.getAttribute("src"), "https://img.test/a.webp");
});

test("a title or empty text you set wins over the profile, and a picture that is not https is never shown", async () => {
  const { q, calls } = run((url) => (url.endsWith("/agent") ? json({ ...PROFILE, avatar_url: "javascript:alert(1)" }) : json({})), { agent: true, title: "Ask HR", emptyText: "Type here." });
  await until(() => calls.length === 1);
  await tick(40);
  assert.equal(q(".rz-title").textContent, "Ask HR");
  assert.equal(q<HTMLElement>(".rz-head .rz-avatar").hidden, true);
  assert.equal(q<HTMLImageElement>(".rz-head .rz-avatar").getAttribute("src"), null);
  assert.equal(q(".rz-empty").textContent, "Type here.");
});

test("if the profile cannot be read the chat still works, and agent:false asks nothing", async () => {
  const { q, calls } = run(() => json({ detail: "nope" }, 502), { agent: true });
  await until(() => calls.length === 1);
  await tick(40);
  assert.equal(q(".rz-title").textContent, "Chat");
  assert.ok(q<HTMLElement>(".rz-error").hidden, "no error is shown for a missing profile");
  const off = run(() => json({}), { agent: false });
  await tick(30);
  assert.equal(off.calls.length, 0);
});
