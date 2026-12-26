import { readEvents } from "./stream.ts";
import { ChatError, type AgentProfile, type Message, type SessionSummary, type StreamEvent } from "./types.ts";

export interface ClientOptions {
  /** Where your server mounts the chat handler, e.g. "/api/rezonnence". */
  endpoint: string;
  /** For tests, or a custom transport. */
  fetch?: typeof fetch;
  /** Extra headers on every call (your own CSRF token, say). */
  headers?: Record<string, string> | (() => Record<string, string>);
}

export interface Client {
  /** The agent's name, short description, bio and picture. */
  agent(): Promise<AgentProfile>;
  sessions(opts?: { limit?: number; offset?: number }): Promise<{ sessions: SessionSummary[]; more: boolean }>;
  createSession(): Promise<{ session_id: string; started_at: string }>;
  messages(sessionId: string, opts?: { limit?: number; before?: number }): Promise<{ messages: Message[]; more: boolean }>;
  /** Send a message and stream the reply. Resolves when the reply is complete. */
  send(sessionId: string, content: string, opts?: { onEvent?: (e: StreamEvent) => void; signal?: AbortSignal }): Promise<void>;
  /** The address of a file a card carries (a picture's source, a download link). Your server checks the person and redirects. */
  fileUrl(fileId: string): string;
}

const GUARD = { "x-rezonnence-chat": "1" };

async function failure(res: Response): Promise<ChatError> {
  let detail = "";
  try {
    const body = (await res.json()) as { detail?: unknown };
    detail = typeof body.detail === "string" ? body.detail : "";
  } catch {
    /* no body */
  }
  const fallback: Record<number, string> = {
    401: "Please sign in to chat.",
    403: "You do not have access to this agent.",
    404: "That chat was not found.",
    409: "The agent is still answering. Please wait a moment.",
    429: "Too many messages. Please wait a moment.",
  };
  return new ChatError(detail || fallback[res.status] || "Something went wrong. Please try again.", res.status);
}

export function createClient(options: ClientOptions): Client {
  const base = options.endpoint.replace(/\/+$/, "");
  const call = options.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const headers = (extra: Record<string, string> = {}) => ({
    ...(typeof options.headers === "function" ? options.headers() : options.headers),
    ...extra,
  });

  async function json<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await call(base + path, { credentials: "same-origin", ...init, headers: headers(init.headers as Record<string, string>) });
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      throw new ChatError("Could not reach the chat. Check your connection.", 0);
    }
    if (!res.ok) throw await failure(res);
    return (await res.json()) as T;
  }

  const query = (o: Record<string, number | undefined>) => {
    const q = Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${v}`).join("&");
    return q ? `?${q}` : "";
  };

  return {
    agent: () => json("/agent"),
    sessions: (o = {}) => json(`/sessions${query({ limit: o.limit, offset: o.offset })}`),
    createSession: () => json("/sessions", { method: "POST", headers: { ...GUARD, "content-type": "application/json" }, body: "{}" }),
    messages: (id, o = {}) => json(`/sessions/${encodeURIComponent(id)}/messages${query({ limit: o.limit, before: o.before })}`),
    async send(id, content, o = {}) {
      let res: Response;
      try {
        res = await call(`${base}/sessions/${encodeURIComponent(id)}/messages`, {
          method: "POST", credentials: "same-origin", signal: o.signal,
          headers: headers({ ...GUARD, "content-type": "application/json", accept: "text/event-stream" }),
          body: JSON.stringify({ content }),
        });
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        throw new ChatError("Could not reach the chat. Check your connection.", 0);
      }
      if (!res.ok) throw await failure(res);
      if (!res.body) throw new ChatError("The reply could not be read.", 0);
      try {
        for await (const event of readEvents(res.body)) o.onEvent?.(event);
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        throw new ChatError("The connection was lost.", 0, true);   // the reply is still saved: read the session again
      }
    },
    fileUrl: (fileId) => `${base}/files/${encodeURIComponent(fileId)}`,
  };
}
