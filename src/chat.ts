import { createClient, type Client, type ClientOptions } from "./client.ts";
import { openLightbox, openPage } from "./lightbox.ts";
import { renderMessage } from "./render.ts";
import { renderWorking, WORKING_CSS } from "./working.ts";
import { Reply } from "./stream.ts";
import { CSS } from "./styles.ts";
import { ChatError, type AgentProfile, type Message, type SessionSummary } from "./types.ts";

export type ThemeKey = "accent" | "accent-fg" | "bg" | "fg" | "muted" | "border" | "soft" | "user-bg" | "user-fg" | "radius" | "font" | "height";

export interface ChatOptions extends ClientOptions {
  /** Open this chat. Without it a new chat starts, and is only created when the person writes. */
  sessionId?: string;
  /** With no `sessionId`: "new" (default) starts an empty chat; "latest" reopens the person's most recent chat, as chat apps do when you come back. */
  startWith?: "new" | "latest";
  /** Show the list of earlier chats and a New chat button. Default true. */
  sessions?: boolean;
  /** Heading in the chat's top bar. Without it, the agent's own name. Pass "" for none. */
  title?: string;
  /** Show the agent's picture, name and description from its Profile (read once, by itself). Default true; false asks nothing. */
  agent?: boolean;
  /** Interactive pages get an Expand button that opens them full screen, in the same sandbox. Follows `lightbox` (false removes the button). */
  onPage?: (page: { html: string; title: string }) => void;
  /** A picture opens in a full-screen viewer when clicked (arrow keys step through several, Esc closes). Default true; false leaves
   *  pictures as plain links that open in a new tab. */
  lightbox?: boolean;
  /** Use your own viewer instead: called with every picture of the card and the index clicked. Takes the place of the built-in one. */
  onImage?: (pictures: { src: string; alt: string }[], index: number) => void;
  /** Called once the agent's profile has been read, for your own header or page. */
  onAgent?: (agent: AgentProfile) => void;
  placeholder?: string;
  emptyText?: string;
  /** "light" (default), "dark", or "auto" to follow the visitor's device. */
  colorScheme?: "light" | "dark" | "auto";
  /** Colours, radius, font and height, without touching the markup. */
  theme?: Partial<Record<ThemeKey, string>>;
  /** A chat was started or opened. Keep its id to reopen it later. */
  onSession?: (sessionId: string) => void;
  onError?: (error: ChatError) => void;
}

export interface Chat {
  /** Open an earlier chat. */
  open(sessionId: string): Promise<void>;
  /** Start afresh. The chat is created when the person writes. */
  newChat(): void;
  /** Send a message as if the person typed it. */
  send(text: string): Promise<void>;
  /** The current chat's id, once it exists. */
  readonly sessionId: string | null;
  destroy(): void;
}

const PAGE = 30;
const MAX_MESSAGE = 4000;
const RECOVER_EVERY = 3000;
const RECOVER_FOR = 90_000;
const MARKERS = /⟦block:\d+⟧/g;

export function mountChat(container: HTMLElement, options: ChatOptions): Chat {
  const doc = container.ownerDocument;
  const client: Client = createClient(options);
  const showSessions = options.sessions !== false;
  const onPage = options.onPage ?? (options.lightbox === false ? undefined : (page: { html: string; title: string }) => { openPage(page, doc); });
  const onImage = options.onImage ?? (options.lightbox === false ? undefined : (pictures: { src: string; alt: string }[], index: number) => { openLightbox(pictures, index, doc); });

  const host = doc.createElement("div");
  host.style.height = "100%";
  host.setAttribute("data-scheme", options.colorScheme ?? "light");
  for (const [key, value] of Object.entries(options.theme ?? {})) host.style.setProperty(`--rz-${key}`, String(value));
  const root = host.attachShadow({ mode: "open" });
  const style = doc.createElement("style");
  style.textContent = CSS + WORKING_CSS;
  root.append(style);

  const shell = el("div", "rz");
  shell.setAttribute("part", "chat");
  const head = el("div", "rz-head");
  const avatar = el("img", "rz-avatar");
  avatar.alt = "";
  avatar.hidden = true;
  const titles = el("span", "rz-titles");
  const title = el("span", "rz-title");
  title.textContent = options.title ?? "Chat";
  const subtitle = el("span", "rz-subtitle");
  subtitle.hidden = true;
  titles.append(title, subtitle);
  head.append(avatar, titles);
  const chatsButton = button("Chats", "rz-btn");
  const newButton = button("New chat", "rz-btn");
  if (showSessions) head.append(chatsButton, newButton);
  const log = el("div", "rz-log");
  log.setAttribute("role", "log");
  log.setAttribute("aria-live", "polite");
  log.setAttribute("aria-label", "Conversation");
  const status = el("div", "rz-status");
  status.setAttribute("aria-live", "polite");
  const problem = el("div", "rz-error");
  problem.hidden = true;
  const form = el("form", "rz-form");
  const input = doc.createElement("textarea");
  input.rows = 1;
  input.maxLength = MAX_MESSAGE;
  input.placeholder = options.placeholder ?? "Write a message";
  input.setAttribute("aria-label", "Message");
  const send = button("Send", "rz-send");
  send.type = "submit";
  form.append(input, send);
  shell.append(...(options.title === "" && !showSessions ? [] : [head]), log, status, problem, form);
  root.append(shell);
  container.append(host);

  let profile: AgentProfile | null = null;
  let sessionId: string | null = options.sessionId ?? null;
  let messages: Message[] = [];
  let older: { more: boolean; before: number | null } = { more: false, before: null };
  let busy = false;
  let alive = true;
  let working: Reply | null = null;
  let reconnecting = false;
  let lastText = "";
  let counter = 0;
  let frame = 0;
  const aborter = new AbortController();

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
    const n = doc.createElement(tag);
    n.className = cls;
    return n;
  }
  function button(label: string, cls: string): HTMLButtonElement {
    const b = el("button", cls);
    b.type = "button";
    b.textContent = label;
    return b;
  }

  const fileUrl = (id: string) => client.fileUrl(id);

  // ---------------------------------------------------------------- drawing
  function nearBottom(): boolean {
    return log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  }
  function toBottom(): void {
    log.scrollTop = log.scrollHeight;
  }

  function draw(stick = true): void {
    const follow = stick && nearBottom();
    log.replaceChildren();
    if (older.more) {
      const more = button("Load earlier messages", "rz-btn");
      more.style.alignSelf = "center";
      more.addEventListener("click", () => void loadEarlier());
      log.append(more);
    }
    if (!messages.length && !working) {
      const empty = el("div", "rz-empty");
      if (profile && options.emptyText === undefined) {
        // The agent introduces itself: its picture, name and what the owner wrote about it.
        if (profile.avatar_url && /^https:\/\//i.test(profile.avatar_url)) {
          const big = el("img", "rz-avatar rz-avatar-big");
          big.src = profile.avatar_url;
          big.alt = "";
          big.referrerPolicy = "no-referrer";
          empty.append(big);
        }
        const who = doc.createElement("strong");
        who.textContent = profile.name;
        empty.append(who);
        const about = profile.bio || profile.description;
        if (about) empty.append(Object.assign(doc.createElement("p"), { textContent: about }));
        empty.append(Object.assign(doc.createElement("p"), { className: "rz-hint", textContent: "Ask anything to get started." }));
      } else {
        empty.textContent = options.emptyText ?? "Ask anything to get started.";
      }
      log.append(empty);
    }
    for (const m of messages) {
      const node = renderMessage(m, { fileUrl, document: doc, onImage, onPage });
      if (m.failed) node.classList.add("rz-failed");
      log.append(node);
    }
    if (working) {
      // While it is being written: the words so far. Its pictures, pages and files appear when it is complete.
      const node = renderMessage({ role: "assistant", content: working.text.replace(MARKERS, ""), blocks: [] }, { fileUrl, document: doc, onImage, onPage });
      const bubble = node.querySelector(".rz-bubble") ?? node;
      const wording = working.text.replace(MARKERS, "").trim();
      // Nothing written yet: show what it is doing. Once words arrive they take over, unless it announces more work.
      if (!wording || working.status) bubble.append(renderWorking(doc, working.status));
      log.append(node);
    }
    status.textContent = reconnecting ? "Reconnecting…" : "";
    if (follow) toBottom();
  }

  function soon(): void {
    if (frame) return;
    frame = (doc.defaultView ?? window).requestAnimationFrame(() => { frame = 0; if (alive) draw(); });
  }

  function say(message: string, retry?: () => void): void {
    problem.hidden = !message;
    problem.replaceChildren();
    if (!message) return;
    const text = doc.createElement("span");
    text.textContent = message;
    problem.append(text);
    if (retry) {
      const again = button("Try again", "rz-btn");
      again.addEventListener("click", () => { say(""); retry(); });
      problem.append(again);
    }
  }

  function setBusy(on: boolean): void {
    busy = on;
    send.disabled = on;
    input.disabled = on;
    log.setAttribute("aria-busy", String(on));
    if (!on) input.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- loading
  const fromServer = (m: Message): Message => ({ ...m, blocks: Array.isArray(m.blocks) ? m.blocks : [] });

  async function load(id: string): Promise<void> {
    const page = await client.messages(id, { limit: PAGE });
    messages = page.messages.map(fromServer);
    older = { more: page.more, before: messages[0] ? Number(messages[0].id) : null };
  }

  async function loadEarlier(): Promise<void> {
    if (!sessionId || !older.before) return;
    try {
      const page = await client.messages(sessionId, { limit: PAGE, before: older.before });
      const height = log.scrollHeight;
      messages = [...page.messages.map(fromServer), ...messages];
      older = { more: page.more, before: messages[0] ? Number(messages[0].id) : null };
      draw(false);
      log.scrollTop += log.scrollHeight - height;
    } catch (e) {
      fail(e);
    }
  }

  function fail(e: unknown, retry?: () => void): void {
    const error = e instanceof ChatError ? e : new ChatError("Something went wrong. Please try again.", 0);
    options.onError?.(error);
    say(error.message, retry);
  }

  async function open(id: string): Promise<void> {
    if (busy) return;
    say("");
    try {
      await load(id);
      sessionId = id;
      options.onSession?.(id);
      closePanel();
      draw(false);
      toBottom();
    } catch (e) {
      fail(e);
    }
  }

  function newChat(): void {
    if (busy) return;
    sessionId = null;
    messages = [];
    older = { more: false, before: null };
    say("");
    closePanel();
    draw();
    input.focus();
  }

  // ---------------------------------------------------------------- the earlier chats
  let panel: HTMLElement | null = null;
  function closePanel(): void {
    panel?.remove();
    panel = null;
  }
  async function openPanel(): Promise<void> {
    if (panel) return closePanel();
    const p = el("div", "rz-panel");
    const bar = el("div", "rz-head");
    const t = el("span", "rz-title rz-grow");
    t.textContent = "Earlier chats";
    const close = button("Close", "rz-btn");
    close.addEventListener("click", closePanel);
    bar.append(t, close);
    const list = el("ul", "rz-list");
    p.append(bar, list);
    shell.append(p);
    panel = p;
    let offset = 0;
    const more = button("Show more", "rz-btn");
    more.style.margin = "6px auto";
    const fill = async () => {
      try {
        const page = await client.sessions({ limit: 20, offset });
        for (const s of page.sessions) list.append(row(s));
        offset += page.sessions.length;
        more.remove();
        if (page.more) p.append(more);
        if (!list.childElementCount) {
          const none = el("p", "rz-empty");
          none.textContent = "No earlier chats yet.";
          list.append(none);
        }
      } catch (e) {
        fail(e);
        closePanel();
      }
    };
    more.addEventListener("click", () => void fill());
    await fill();
    close.focus();
  }
  function row(s: SessionSummary): HTMLElement {
    const li = doc.createElement("li");
    const b = el("button", "rz-row");
    b.type = "button";
    const name = doc.createElement("b");
    name.textContent = s.title || "Chat";
    const when = doc.createElement("small");
    when.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(s.last_at));
    b.append(name, when);
    b.addEventListener("click", () => void open(s.session_id));
    li.append(b);
    return li;
  }

  // ---------------------------------------------------------------- talking
  /** The connection broke mid-reply. The reply is still being written on our side: read the chat until it is there. */
  async function recover(id: string, since: number): Promise<boolean> {
    reconnecting = true;
    status.textContent = "Reconnecting…";
    const until = Date.now() + RECOVER_FOR;
    try {
    while (alive && Date.now() < until) {
      await new Promise((r) => setTimeout(r, RECOVER_EVERY));
      try {
        const page = await client.messages(id, { limit: PAGE });
        const last = page.messages.at(-1);
        if (last && last.role === "assistant" && Number(last.id) > since) {
          messages = page.messages.map(fromServer);
          older = { more: page.more, before: messages[0] ? Number(messages[0].id) : null };
          return true;
        }
      } catch {
        /* keep trying until the time is up */
      }
    }
    return false;
    } finally {
      reconnecting = false;
      if (alive) status.textContent = "";
    }
  }

  async function submit(raw: string): Promise<void> {
    const text = raw.trim().slice(0, MAX_MESSAGE);
    if (!text || busy || !alive) return;
    lastText = text;
    say("");
    setBusy(true);
    try {
      if (!sessionId) {
        sessionId = (await client.createSession()).session_id;
        options.onSession?.(sessionId);
      }
    } catch (e) {
      setBusy(false);
      fail(e, () => void submit(text));
      return;
    }
    const id = sessionId;
    const mine: Message = { id: `u${++counter}`, role: "user", content: text, blocks: [], pending: true };
    messages = [...messages, mine];
    const reply = new Reply();
    working = reply;
    draw();
    toBottom();
    const since = messages.reduce((n, m) => (typeof m.id === "number" ? Math.max(n, m.id) : n), 0);
    try {
      await client.send(id, text, { signal: aborter.signal, onEvent: (e) => { reply.apply(e); soon(); } });
      working = null;
      if (reply.error) throw new ChatError(reply.error, 500);
      if (reply.userMessage) mine.id = reply.userMessage;
      mine.pending = false;
      messages = [...messages, { id: reply.messageId ?? `a${++counter}`, role: "assistant", content: reply.text, blocks: reply.cards }];
    } catch (e) {
      working = null;
      if ((e as Error).name === "AbortError") return;
      if (e instanceof ChatError && e.sent) {
        // The server had the message and the connection broke: the reply is still being written and saved.
        if (await recover(id, since)) { setBusy(false); draw(false); toBottom(); return; }
      }
      mine.pending = false;
      mine.failed = true;
      if (!reply.userMessage) messages = messages.filter((m) => m !== mine);   // never reached us: no trace of it
      if (reply.text.trim()) messages = [...messages, { id: `a${++counter}`, role: "assistant", content: reply.text, blocks: reply.cards }];
      setBusy(false);
      draw();
      fail(e, () => void submit(text));
      return;
    }
    setBusy(false);
    draw();
    toBottom();
  }

  // ---------------------------------------------------------------- the person's hands
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value;
    if (!text.trim() || busy) return;
    input.value = "";
    input.style.height = "";
    void submit(text);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  });
  chatsButton.addEventListener("click", () => void openPanel());
  newButton.addEventListener("click", newChat);
  doc.addEventListener("keydown", escape);
  function escape(e: KeyboardEvent): void {
    if (e.key === "Escape" && panel) closePanel();
  }

  /** The agent's profile, for the top bar and the empty chat. A failure here is not worth interrupting anyone for. */
  async function loadAgent(): Promise<void> {
    try {
      profile = await client.agent();
    } catch {
      return;
    }
    if (!alive) return;
    if (options.title === undefined) title.textContent = profile.name;
    if (profile.description && options.title !== "") {
      subtitle.textContent = profile.description;
      subtitle.hidden = false;
    }
    if (profile.avatar_url && /^https:\/\//i.test(profile.avatar_url)) {
      avatar.src = profile.avatar_url;
      avatar.referrerPolicy = "no-referrer";
      avatar.hidden = false;
    }
    options.onAgent?.(profile);
    if (!messages.length && !working) draw(false);
  }

  /** Coming back: the person's latest chat, if they have one. */
  async function openLatest(): Promise<void> {
    try {
      const latest = (await client.sessions({ limit: 1 })).sessions[0];
      if (latest && !sessionId && !busy) await open(latest.session_id);
    } catch (e) {
      fail(e);
    }
  }

  draw(false);
  if (options.agent !== false) void loadAgent();
  if (sessionId) void open(sessionId);
  else if (options.startWith === "latest") void openLatest();

  return {
    open,
    newChat,
    send: submit,
    get sessionId() { return sessionId; },
    destroy() {
      alive = false;
      aborter.abort();
      doc.removeEventListener("keydown", escape);
      host.remove();
    },
  };
}
