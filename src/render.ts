import { renderMarkdown } from "./markdown.ts";
import { createSandboxFrame } from "./sandbox.ts";
import type { Card, Message } from "./types.ts";

export interface RenderOptions {
  /** Address of a file by its id (the client's `fileUrl`). Without it, a card's files and file pictures are left out. */
  fileUrl?: (fileId: string) => string;
  /** The document to build in. */
  document?: Document;
  /** Called when a picture is clicked, with every picture of its card and the one clicked. Without it a picture is a plain
   *  link that opens in a new tab. Return nothing; the chat passes its viewer (or your own function) here. */
  onImage?: (pictures: { src: string; alt: string }[], index: number) => void;
  /** Called when a page card's Expand button is pressed, with the page. Without it a page card has no Expand button. */
  onPage?: (page: { html: string; title: string }) => void;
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
    list.setAttribute("aria-label", "Pictures");
    const shown: { src: string; alt: string }[] = [];
    for (const image of (card as Extract<Card, { type: "images" }>).images) {
      const src = image.file_id ? opts.fileUrl?.(image.file_id) : image.url && https(image.url) ? image.url : undefined;
      if (src) shown.push({ src, alt: image.caption ?? "" });
    }
    if (!shown.length) return null;
    // One picture is shown large, in its own proportions; several as even thumbnails.
    list.className = shown.length === 1 ? "rz-images rz-one" : "rz-images rz-many";
    shown.forEach((pic, index) => {
      const li = doc.createElement("li");
      const a = doc.createElement("a");
      a.href = pic.src;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.title = pic.alt ? `${pic.alt} (click to enlarge)` : "Click to enlarge";
      const img = doc.createElement("img");
      img.src = pic.src;
      img.alt = pic.alt;
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      a.append(img);
      if (opts.onImage) {
        a.addEventListener("click", (e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // a new-tab click still opens the original
          e.preventDefault();
          opts.onImage!(shown, index);
        });
      }
      li.append(a);
      list.append(li);
    });
    return list;
  }
  if (card.type === "html") {
    const page = card as Extract<Card, { type: "html" }>;
    if (typeof page.html !== "string" || !page.html) return null;
    const figure = doc.createElement("figure");
    figure.className = "rz-page";
    if (page.title || opts.onPage) {
      const caption = doc.createElement("figcaption");
      const label = doc.createElement("span");
      label.className = "rz-cap";
      label.textContent = page.title ?? "";
      caption.append(label);
      if (opts.onPage) {
        const expand = doc.createElement("button");
        expand.type = "button";
        expand.className = "rz-expand";
        expand.textContent = "Expand";
        expand.setAttribute("aria-label", page.title ? `View ${page.title} full screen` : "View full screen");
        expand.addEventListener("click", () => opts.onPage!({ html: page.html, title: page.title ?? "" }));
        caption.append(expand);
      }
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
