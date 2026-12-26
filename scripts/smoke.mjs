// A live check of an executive agent's API, for the first real run: node scripts/smoke.mjs
//   REZONNENCE_API_KEY=rzk_…  SMOKE_EMAIL=person@company.com  [SMOKE_OTHER_EMAIL=other@company.com]  [SMOKE_CHART=1]
//   [REZONNENCE_BASE=https://api.rezonnence.com]
// It makes a chat, sends a message, reads the stream, reads the chat back, and (optionally) checks that another person
// cannot see it and that a chart request comes back with an interactive page. It leaves one chat behind.
import { pathToFileURL } from "node:url";

export async function smoke({ base = "https://api.rezonnence.com", key, email, otherEmail, chart = false, log = console.log } = {}) {
  if (!key?.startsWith("rzk_")) throw new Error("Set REZONNENCE_API_KEY to your API key (rzk_…).");
  if (!email) throw new Error("Set SMOKE_EMAIL to an email that is on the agent's Add users list.");
  base = base.replace(/\/+$/, "");
  const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  const results = [];
  const step = async (name, run) => {
    try {
      const note = await run();
      results.push({ name, ok: true });
      log(`  ok    ${name}${note ? ` (${note})` : ""}`);
    } catch (e) {
      results.push({ name, ok: false, error: e.message });
      log(`  FAIL  ${name}: ${e.message}`);
      throw e;
    }
  };
  const call = async (path, init = {}) => {
    const res = await fetch(base + path, { ...init, headers: { ...headers, ...init.headers } });
    return res;
  };
  const need = async (res, status = 200) => {
    if (res.status !== status) throw new Error(`expected ${status}, got ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res;
  };
  const ask = async (sessionId, content) => {
    const res = await need(await call(`/v1/api/sessions/${sessionId}/messages`, { method: "POST", body: JSON.stringify({ user_email: email, content }) }));
    const events = [];
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop();
      for (const p of parts) if (p.startsWith("data: ")) events.push(JSON.parse(p.slice(6)));
    }
    return events;
  };

  log(`Checking ${base} as ${email}`);
  let sessionId;
  try {
    await step("the guide is served", async () => { const t = await (await need(await fetch(`${base}/v1/api/guide`))).text(); if (!t.includes("executive agent")) throw new Error("unexpected guide"); });
    await step("a wrong key is refused", async () => { await need(await fetch(`${base}/v1/api/sessions`, { method: "POST", headers: { authorization: "Bearer rzk_wrong", "content-type": "application/json" }, body: JSON.stringify({ user_email: email }) }), 401); });
    await step("the agent's profile is served", async () => {
      const a = await (await need(await call("/v1/api/agent"))).json();
      if (!a.name || !a.handle) throw new Error("no name in the profile");
      return `${a.name}${a.avatar_url ? ", with a picture" : ", no picture set"}`;
    });
    await step("a session is made for the person", async () => {
      sessionId = (await (await need(await call("/v1/api/sessions", { method: "POST", body: JSON.stringify({ user_email: email }) }))).json()).session_id;
      return sessionId;
    });
    await step("a message is answered as a stream", async () => {
      const events = await ask(sessionId, "Reply with one short sentence saying you are ready.");
      const done = events.find((e) => e.done);
      const text = events.filter((e) => e.delta).map((e) => e.delta).join("");
      if (events.find((e) => e.error)) throw new Error(events.find((e) => e.error).error);
      if (!done || !text.trim()) throw new Error("the reply did not complete");
      return `${text.trim().slice(0, 50)}…`;
    });
    await step("the chat is read back from the database", async () => {
      const { messages } = await (await need(await call(`/v1/api/sessions/${sessionId}/messages?user_email=${encodeURIComponent(email)}`))).json();
      if (messages.length !== 2 || messages[0].role !== "user" || messages[1].role !== "assistant") throw new Error("expected the question and the answer");
    });
    await step("the person's chats list it", async () => {
      const { sessions } = await (await need(await call(`/v1/api/sessions?user_email=${encodeURIComponent(email)}`))).json();
      if (!sessions.some((s) => s.session_id === sessionId)) throw new Error("the new chat is not listed");
    });
    if (otherEmail) {
      await step("another person cannot read it", async () => { await need(await call(`/v1/api/sessions/${sessionId}/messages?user_email=${encodeURIComponent(otherEmail)}`), 404); });
    }
    if (chart) {
      await step("a chart request comes back with an interactive page", async () => {
        const events = await ask(sessionId, "Make a small bar chart of these numbers: A 3, B 5, C 2.");
        const page = events.find((e) => e.block?.type === "html");
        if (!page) throw new Error("no interactive page came back (the agent may not have the tools for it)");
        return `${page.block.html.length} characters`;
      });
    }
  } catch {
    /* the failing step is already reported */
  }
  const failed = results.filter((r) => !r.ok);
  log(failed.length ? `\n${failed.length} check(s) failed.` : `\nAll ${results.length} checks passed.`);
  return { ok: failed.length === 0, results, sessionId };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { REZONNENCE_API_KEY: key, REZONNENCE_BASE: base, SMOKE_EMAIL: email, SMOKE_OTHER_EMAIL: otherEmail, SMOKE_CHART } = process.env;
  smoke({ key, base, email, otherEmail, chart: SMOKE_CHART === "1" }).then((r) => process.exit(r.ok ? 0 : 1), (e) => { console.error(e.message); process.exit(2); });
}
