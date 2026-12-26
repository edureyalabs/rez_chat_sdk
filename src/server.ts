/**
 * The server half. It sits on one route of YOUR server, signs the person in with YOUR login, and talks to Rezonnence with your
 * API key. The browser never sees the key, and it never says who it is: the person's email comes from your own session
 * (`user`), so a visitor can only ever read and write their own chats.
 *
 *   // Next.js: app/api/rezonnence/[...path]/route.ts
 *   import { createChatHandler } from "@rezonnence/chat/server";
 *   export const { GET, POST } = createChatHandler({
 *     apiKey: process.env.REZONNENCE_API_KEY!,
 *     user: async (req) => (await getSession(req))?.user.email,   // your own login; return nothing if signed out
 *   });
 */

export interface ChatHandlerOptions {
  /** Your executive agent's API key (rzk_…). Keep it in your server's environment. */
  apiKey: string;
  /** Who is talking, from YOUR login. Return their email, as it was added under Add users, or nothing when not signed in. */
  user: (request: Request) => Promise<string | { email: string } | null | undefined> | string | { email: string } | null | undefined;
  /** Rezonnence's address. Default https://api.rezonnence.com. */
  baseUrl?: string;
  /** Other sites (besides your own address) whose pages may call this route. Default none. */
  allowedOrigins?: string[];
  /** For tests. */
  fetch?: typeof fetch;
}

type Handler = ((request: Request) => Promise<Response>) & { GET: Handler; POST: Handler };

const ID = "[0-9a-fA-F-]{36}";
const ROUTES = {
  agent: new RegExp(`/agent$`),
  sessions: new RegExp(`/sessions$`),
  messages: new RegExp(`/sessions/(${ID})/messages$`),
  file: new RegExp(`/files/(${ID})$`),
};
const MAX_BODY = 16 * 1024;
const QUICK_MS = 30_000;
const NO_STORE = { "cache-control": "private, no-store" };

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...NO_STORE, ...extra } });
const fail = (status: number, detail: string) => json({ detail }, status);

/** Cross-site pages must not be able to use a visitor's login to talk to the agent. */
function sameSite(request: Request, allowed: string[]): boolean {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if (origin) {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
    try {
      const o = new URL(origin);
      if (o.host === host || allowed.includes(o.origin)) return true;
    } catch {
      /* not a URL */
    }
    return false;
  }
  return !site || site === "same-origin" || site === "none" || site === "same-site";
}

export function createChatHandler(options: ChatHandlerOptions): Handler {
  if (!options.apiKey || !options.apiKey.startsWith("rzk_")) throw new Error("createChatHandler: apiKey must be your Rezonnence API key (it starts with rzk_).");
  const base = (options.baseUrl ?? "https://api.rezonnence.com").replace(/\/+$/, "");
  const call = options.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const allowed = options.allowedOrigins ?? [];

  async function upstream(path: string, init: RequestInit & { quick?: boolean } = {}): Promise<Response> {
    const { quick, ...rest } = init;
    return call(base + path, {
      ...rest,
      redirect: "manual",
      headers: { authorization: `Bearer ${options.apiKey}`, ...(rest.headers as Record<string, string>) },
      signal: quick ? AbortSignal.timeout(QUICK_MS) : rest.signal,
    });
  }

  /** What the person is told when we pass an error on: our own plain words, or the backend's for the things they can act on. */
  async function relay(res: Response): Promise<Response> {
    if (res.ok) {
      const type = res.headers.get("content-type") ?? "application/json";
      return new Response(res.body, { status: res.status, headers: { "content-type": type, ...NO_STORE } });
    }
    let detail = "";
    try {
      detail = String(((await res.json()) as { detail?: unknown }).detail ?? "");
    } catch {
      /* no body */
    }
    if (res.status === 401 || res.status === 403 && /api key/i.test(detail)) {
      console.error("[rezonnence] the API key was refused:", detail || res.status);
      return fail(502, "The chat is not set up correctly. Please try again later.");
    }
    if (res.status === 403) return fail(403, "You do not have access to this agent.");
    if ([404, 409, 422, 429].includes(res.status)) return fail(res.status, detail || "That could not be done.");
    if (res.status === 503) return fail(503, detail || "The agent is not available right now.");
    console.error("[rezonnence] upstream error", res.status, detail.slice(0, 200));
    return fail(502, "The agent could not be reached. Please try again.");
  }

  const handler = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname.replace(/\/+$/, "");
    const method = request.method.toUpperCase();
    const route =
      (ROUTES.messages.exec(path) && "messages") || (ROUTES.sessions.test(path) && "sessions") || (ROUTES.file.exec(path) && "file") || (ROUTES.agent.test(path) && "agent") || null;
    if (!route) return fail(404, "Not found.");
    if (method !== "GET" && method !== "POST") return fail(405, "Method not allowed.");
    if (!sameSite(request, allowed)) return fail(403, "Cross-site requests are not allowed.");
    if (method === "POST" && (request.headers.get("x-rezonnence-chat") !== "1" || !(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json"))) {
      return fail(400, "Bad request.");
    }

    let who: Awaited<ReturnType<ChatHandlerOptions["user"]>>;
    try {
      who = await options.user(request);
    } catch (e) {
      console.error("[rezonnence] user() failed:", e);
      return fail(500, "Could not tell who you are. Please try again.");
    }
    const email = (typeof who === "string" ? who : who?.email ?? "").trim().toLowerCase();
    if (!email || email.length > 254 || !email.includes("@")) return fail(401, "Please sign in to chat.");

    try {
      if (route === "agent") {
        if (method !== "GET") return fail(405, "Method not allowed.");
        return relay(await upstream("/v1/api/agent", { quick: true }));
      }
      if (route === "sessions") {
        if (method === "POST") return relay(await upstream("/v1/api/sessions", { method: "POST", quick: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ user_email: email }) }));
        const q = new URL(request.url).searchParams;
        const params = new URLSearchParams({ user_email: email });
        for (const k of ["limit", "offset"]) if (/^\d{1,3}$/.test(q.get(k) ?? "")) params.set(k, q.get(k)!);
        return relay(await upstream(`/v1/api/sessions?${params}`, { quick: true }));
      }

      if (route === "messages") {
        const id = ROUTES.messages.exec(path)![1]!;
        if (method === "GET") {
          const q = new URL(request.url).searchParams;
          const params = new URLSearchParams({ user_email: email });
          for (const k of ["limit", "before"]) if (/^\d{1,10}$/.test(q.get(k) ?? "")) params.set(k, q.get(k)!);
          return relay(await upstream(`/v1/api/sessions/${id}/messages?${params}`, { quick: true }));
        }
        const raw = await request.text();
        if (raw.length > MAX_BODY) return fail(413, "That message is too long.");
        let content: unknown;
        try {
          content = (JSON.parse(raw) as { content?: unknown }).content;
        } catch {
          return fail(400, "Bad request.");
        }
        if (typeof content !== "string" || !content.trim() || content.length > 4000) return fail(422, "Write a message of up to 4000 characters.");
        // The reply streams straight through. If the browser leaves, the agent still finishes and saves it.
        const res = await upstream(`/v1/api/sessions/${id}/messages`, {
          method: "POST", signal: request.signal, headers: { "content-type": "application/json", accept: "text/event-stream" },
          body: JSON.stringify({ user_email: email, content }),
        });
        if (!res.ok || !res.body) return relay(res);
        return new Response(res.body, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
      }

      // A file a reply carries: a link that works for an hour, minted now for this person.
      const id = ROUTES.file.exec(path)![1]!;
      const res = await upstream(`/v1/api/files/${id}?user_email=${encodeURIComponent(email)}`, { quick: true });
      if (!res.ok) return relay(res);
      const { url } = (await res.json()) as { url?: string };
      if (!url || !/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(url)) return fail(404, "That file is not available.");
      return new Response(null, { status: 302, headers: { location: url, ...NO_STORE, "referrer-policy": "no-referrer" } });
    } catch (e) {
      if ((e as Error).name === "AbortError" || (e as Error).name === "TimeoutError") return fail(504, "The agent took too long to answer. Please try again.");
      console.error("[rezonnence] could not reach Rezonnence:", (e as Error).message);
      return fail(502, "The agent could not be reached. Please try again.");
    }
  };
  const h = handler as Handler;
  h.GET = h;
  h.POST = h;
  return h;
}

/** For Express, Fastify or plain Node servers: `app.use("/api/rezonnence", toNodeHandler(handler))`. */
export function toNodeHandler(handler: (request: Request) => Promise<Response>) {
  return async (req: import("node:http").IncomingMessage & { originalUrl?: string }, res: import("node:http").ServerResponse): Promise<void> => {
    const proto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0] || ((req.socket as { encrypted?: boolean }).encrypted ? "https" : "http");
    const url = `${proto}://${req.headers.host ?? "localhost"}${req.originalUrl ?? req.url ?? "/"}`;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
    const abort = new AbortController();
    res.on("close", () => { if (!res.writableEnded) abort.abort(); });
    let body: BodyInit | undefined;
    if (req.method !== "GET" && req.method !== "HEAD") {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) {
        size += (c as Buffer).length;
        if (size > MAX_BODY) { res.statusCode = 413; res.end(JSON.stringify({ detail: "That message is too long." })); return; }
        chunks.push(c as Buffer);
      }
      body = Buffer.concat(chunks);
    }
    const out = await handler(new Request(url, { method: req.method, headers, body, signal: abort.signal }));
    res.statusCode = out.status;
    out.headers.forEach((v, k) => res.setHeader(k, v));
    if (!out.body) { res.end(); return; }
    const reader = out.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(value);
      }
    } catch {
      /* the browser left */
    }
    res.end();
  };
}
