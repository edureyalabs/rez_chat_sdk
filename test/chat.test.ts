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

// ---- the working line, and pictures
const gate = () => { let open!: () => void; const p = new Promise<void>((r) => (open = r)); return { p, open }; };

test("while the agent works, its note is shown in the reply with a moving picture, and it goes when the reply is done", async () => {
  const hold = gate();
  const { q, send, root } = run((url, init) => {
    if (init.method === "POST" && url.endsWith("/sessions")) return json({ session_id: ID, started_at: "x" });
    const body = new ReadableStream({
      async start(c) {
        const enc = new TextEncoder();
        c.enqueue(enc.encode(sse({ user_message: 1 }, { status: "Running code (step 2 of 3)…" })));
        await hold.p;
        c.enqueue(enc.encode(sse({ delta: "Done." }, { done: true, message_id: 2 })));
        c.close();
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  });
  send("go");
  await until(() => root.querySelector(".rz-working span:last-child")?.textContent === "Running code (step 2 of 3)…");
  assert.ok(q(".rz-working .rz-glyph svg .g-code"), "code work has its own drawing");
  assert.equal(q(".rz-working").getAttribute("role"), "status");
  assert.equal(q(".rz-status").textContent, "", "the note lives in the reply, not in a bar under it");
  hold.open();
  await until(() => root.querySelector(".rz-working") === null && (q(".rz-assistant").textContent ?? "").includes("Done."));
});

test("before any note arrives there is still a working line, and a note's words are never read as markup", async () => {
  const hold = gate();
  const { q, send, root } = run((url, init) => {
    if (init.method === "POST" && url.endsWith("/sessions")) return json({ session_id: ID, started_at: "x" });
    const body = new ReadableStream({
      async start(c) {
        const enc = new TextEncoder();
        c.enqueue(enc.encode(sse({ user_message: 1 })));
        await tick(60);
        c.enqueue(enc.encode(sse({ status: "<img src=x onerror=alert(1)> Searching…" })));
        await hold.p;
        c.enqueue(enc.encode(sse({ delta: "ok" }, { done: true, message_id: 2 })));
        c.close();
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  });
  send("go");
  await until(() => root.querySelector(".rz-working") !== null);
  assert.equal(q(".rz-working span:last-child").textContent, "Working on it…");
  await until(() => (q(".rz-working span:last-child").textContent ?? "").includes("Searching"));
  assert.equal(root.querySelectorAll(".rz-working img").length, 0, "the note is text");
  assert.ok(q(".rz-working .g-search"));
  hold.open();
  await until(() => root.querySelector(".rz-working") === null);
});

const PICS = (n: number) => ({ type: "images", images: Array.from({ length: n }, (_, i) => ({ file_id: `p${i}`, caption: `Chart ${i + 1}` })) });
const withPictures = (n: number) => (url: string, init: RequestInit) => {
  if (init.method === "POST" && url.endsWith("/sessions")) return json({ session_id: ID, started_at: "x" });
  return stream({ user_message: 1 }, { delta: "Here." }, { block: PICS(n) }, { delta: "⟦block:0⟧" }, { done: true, message_id: 2 });
};
const viewer = () => [...doc.body.children].find((n) => n.shadowRoot?.querySelector(".lb")) as HTMLElement | undefined;

test("one picture is large, several are a grid, and a click opens the viewer: arrows step, Esc and a click outside close it", async () => {
  const one = run(withPictures(1));
  one.send("pic");
  await until(() => one.root.querySelector(".rz-images") !== null);
  assert.ok(one.q(".rz-images").classList.contains("rz-one"));

  const { q, send, root } = run(withPictures(3));
  send("pics");
  await until(() => root.querySelector(".rz-images") !== null);
  assert.ok(q(".rz-images").classList.contains("rz-many"));
  assert.equal(root.querySelectorAll(".rz-images img").length, 3);
  assert.equal(viewer(), undefined);

  root.querySelectorAll<HTMLAnchorElement>(".rz-images a")[1]!.click();
  const lb = viewer()!.shadowRoot!;
  assert.equal(lb.querySelector("img")!.getAttribute("src"), "/api/rz/files/p1");
  assert.match(lb.querySelector(".cap")!.textContent!, /Chart 2 \(2 of 3\)/);
  doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  assert.equal(lb.querySelector("img")!.getAttribute("src"), "/api/rz/files/p2");
  doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  assert.equal(lb.querySelector("img")!.getAttribute("src"), "/api/rz/files/p0", "it wraps round");
  doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(viewer(), undefined, "Esc closes it");

  root.querySelectorAll<HTMLAnchorElement>(".rz-images a")[0]!.click();
  const again = viewer()!.shadowRoot!;
  again.querySelector<HTMLElement>(".lb")!.click();
  assert.equal(viewer(), undefined, "a click outside the picture closes it");
  root.querySelectorAll<HTMLAnchorElement>(".rz-images a")[0]!.click();
  viewer()!.shadowRoot!.querySelector<HTMLButtonElement>(".close")!.click();
  assert.equal(viewer(), undefined, "so does Close");
});

test("a site can use its own viewer, or turn the built-in one off", async () => {
  const seen: unknown[] = [];
  const own = run(withPictures(2), { onImage: (pics: unknown, i: number) => seen.push([pics, i]) });
  own.send("p");
  await until(() => own.root.querySelector(".rz-images") !== null);
  own.root.querySelectorAll<HTMLAnchorElement>(".rz-images a")[1]!.click();
  assert.equal(viewer(), undefined, "the built-in viewer stays closed");
  assert.deepEqual(seen, [[[{ src: "/api/rz/files/p0", alt: "Chart 1" }, { src: "/api/rz/files/p1", alt: "Chart 2" }], 1]]);

  const off = run(withPictures(1), { lightbox: false });
  off.send("p");
  await until(() => off.root.querySelector(".rz-images") !== null);
  const a = off.q<HTMLAnchorElement>(".rz-images a");
  const ev = new dom.window.MouseEvent("click", { bubbles: true, cancelable: true });
  a.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, false, "a plain link: opens the picture in a new tab");
  assert.equal(a.target, "_blank");
  assert.equal(viewer(), undefined);
});

// ---- the page viewer
const withPage = (url: string, init: RequestInit) => {
  if (init.method === "POST" && url.endsWith("/sessions")) return json({ session_id: ID, started_at: "x" });
  return stream({ user_message: 1 }, { delta: "Here." }, { block: { type: "html", title: "Challan register", html: "<p id=a>hi</p><script>1</script>" } }, { delta: "⟦block:0⟧" }, { done: true, message_id: 2 });
};
const pageViewer = () => [...doc.body.children].find((n) => n.shadowRoot?.querySelector(".pg")) as HTMLElement | undefined;

test("a page card has an Expand button that opens the same sandboxed page full screen; Esc, Close and a click outside close it", async () => {
  const { q, send, root } = run(withPage);
  send("page");
  await until(() => root.querySelector(".rz-page") !== null);
  assert.equal(q(".rz-cap").textContent, "Challan register");
  assert.equal(pageViewer(), undefined);
  q<HTMLButtonElement>(".rz-expand").click();
  const v = pageViewer()!.shadowRoot!;
  const frame = v.querySelector<HTMLIFrameElement>("iframe")!;
  assert.equal(frame.getAttribute("sandbox"), "allow-scripts", "no same-origin, no top navigation, no popups");
  assert.equal(frame.style.height, "100%", "it fills the viewer");
  assert.match(frame.srcdoc, /Content-Security-Policy/);
  assert.match(frame.srcdoc, /default-src 'none'/);
  assert.match(frame.srcdoc, /<p id=a>hi<\/p>/);
  assert.equal(v.querySelector("h2")!.textContent, "Challan register");
  doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(pageViewer(), undefined, "Esc closes it");
  q<HTMLButtonElement>(".rz-expand").click();
  pageViewer()!.shadowRoot!.querySelector<HTMLButtonElement>(".close")!.click();
  assert.equal(pageViewer(), undefined, "Close closes it");
  q<HTMLButtonElement>(".rz-expand").click();
  pageViewer()!.shadowRoot!.querySelector<HTMLElement>(".lb")!.click();
  assert.equal(pageViewer(), undefined, "a click outside closes it");
});

test("a site can use its own page viewer, or remove the Expand button", async () => {
  const seen: unknown[] = [];
  const own = run(withPage, { onPage: (p: unknown) => seen.push(p) });
  own.send("p");
  await until(() => own.root.querySelector(".rz-expand") !== null);
  own.q<HTMLButtonElement>(".rz-expand").click();
  assert.equal(pageViewer(), undefined);
  assert.deepEqual(seen, [{ html: "<p id=a>hi</p><script>1</script>", title: "Challan register" }]);

  const off = run(withPage, { lightbox: false });
  off.send("p");
  await until(() => off.root.querySelector(".rz-page") !== null);
  assert.equal(off.root.querySelector(".rz-expand"), null);
  assert.equal(off.q(".rz-cap").textContent, "Challan register");
});

test("openPage ignores an empty page and a page that tries to leave its frame is taken down in the viewer too", async () => {
  const { openPage } = await import("../src/lightbox.ts");
  assert.equal(typeof openPage({ html: "   " }, doc), "function");
  assert.equal(pageViewer(), undefined);
  const close = openPage({ html: "<p>x</p>", title: "T" }, doc);
  const frame = pageViewer()!.shadowRoot!.querySelector<HTMLIFrameElement>("iframe")!;
  frame.dispatchEvent(new dom.window.Event("load"));
  frame.dispatchEvent(new dom.window.Event("load"));   // a second load: it navigated away
  assert.ok(pageViewer()!.shadowRoot!.querySelector(".rz-note"), "replaced by a note");
  assert.equal(pageViewer()!.shadowRoot!.querySelector("iframe"), null);
  close();
  assert.equal(pageViewer(), undefined);
});
