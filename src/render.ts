import { renderMarkdown } from "./markdown.ts";
import { createSandboxFrame } from "./sandbox.ts";
import type { Card, Message } from "./types.ts";

export interface RenderOptions {
  /** Address of a file by its id (the client's `fileUrl`). Without it, a card's files and file pictures are left out. */
  fileUrl?: (fileId: string) => string;
  /** The document to build in. */
  document?: Document;
}

const MARKER = /⟦block:(\d+)⟧/;
const https = (u: string) => /^https:\/\//i.test(u);

function size(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** One card as an element, or null for a kind this version does not draw. */
export function renderCard(card: Card, opts: RenderOptions = {}): HTMLElement | null {
  const doc = opts.document ?? document;
  if (card.type === "images") {
    const list = doc.createElement("ul");
    list.className = "rz-images";
    list.setAttribute("aria-label", "Pictures");
    for (const image of (card as Extract<Card, { type: "images" }>).images) {
      const src = image.file_id ? opts.fileUrl?.(image.file_id) : image.url && https(image.url) ? image.url : undefined;
      if (!src) continue;
      const li = doc.createElement("li");
      const a = doc.createElement("a");
      a.href = src;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      const img = doc.createElement("img");
      img.src = src;
      img.alt = image.caption ?? "";
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      a.append(img);
      li.append(a);
      list.append(li);
    }
    return list.childElementCount ? list : null;
  }
  if (card.type === "html") {
    const page = card as Extract<Card, { type: "html" }>;
    if (typeof page.html !== "string" || !page.html) return null;
    const figure = doc.createElement("figure");
    figure.className = "rz-page";
    if (page.title) {
      const caption = doc.createElement("figcaption");
      caption.textContent = page.title;
      figure.append(caption);
    }
    figure.append(createSandboxFrame(doc, page.html, page.title ?? ""));
    return figure;
  }
  if (card.type === "files") {
    const list = doc.createElement("ul");
    list.className = "rz-files";
    list.setAttribute("aria-label", "Files");
    for (const file of (card as Extract<Card, { type: "files" }>).files) {
      if (!opts.fileUrl) continue;
      const li = doc.createElement("li");
      const a = doc.createElement("a");
      a.href = opts.fileUrl(file.id);
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      const name = doc.createElement("span");
      name.className = "rz-file-name";
      name.textContent = file.name;
      const meta = doc.createElement("span");
      meta.className = "rz-file-size";
      meta.textContent = size(file.size);
      a.append(name, meta);
      li.append(a);
      list.append(li);
    }
    return list.childElementCount ? list : null;
  }
  return null;
}

/**
 * A message as an element: a user's words, or an agent's reply with its pictures, interactive pages and files where
 * the agent placed them. Use it to draw a conversation inside your own container.
 */
export function renderMessage(message: Pick<Message, "role" | "content" | "blocks"> & Partial<Message>, opts: RenderOptions = {}): HTMLElement {
  const doc = opts.document ?? document;
  const root = doc.createElement("div");
  root.className = `rz-msg rz-${message.role}`;
  const bubble = doc.createElement("div");
  bubble.className = "rz-bubble";
  if (message.role === "user") {
    bubble.textContent = message.content;
    root.append(bubble);
    return root;
  }
  const used = new Set<number>();
  // Even positions are words, odd ones are the number of a card.
  const parts = message.content.split(new RegExp(MARKER.source));
  parts.forEach((part, i) => {
    if (i % 2 === 0) {
      if (!part.trim()) return;
      const text = doc.createElement("div");
      text.className = "rz-text";
      text.append(renderMarkdown(part.trim(), doc));
      bubble.append(text);
      return;
    }
    const n = Number(part);
    const card = message.blocks?.[n];
    if (!card || used.has(n)) return;
    used.add(n);
    const el = renderCard(card, opts);
    if (el) bubble.append(el);
  });
  // A card the text never placed still shows, at the end.
  (message.blocks ?? []).forEach((card, n) => {
    if (used.has(n)) return;
    const el = renderCard(card, opts);
    if (el) bubble.append(el);
  });
  root.append(bubble);
  return root;
}
