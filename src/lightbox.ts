import { createSandboxFrame } from "./sandbox.ts";

/** A full-screen viewer for pictures. The chat uses it when a picture is clicked; call `openLightbox` yourself to show any
 *  list of pictures the same way. It builds its own element on the page, so it is never clipped by the chat or your layout:
 *  Esc or a click outside closes it, the arrow keys step through several pictures, and focus returns to where it was. */

export interface Picture {
  src: string;
  alt?: string;
}

const CSS = `
:host{all:initial}
*{box-sizing:border-box}
.lb{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(8,10,14,.86);padding:16px;font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#fff}
.stage{display:flex;flex-direction:column;align-items:center;gap:12px;max-width:100%;max-height:100%}
img{display:block;max-width:min(96vw,1400px);max-height:calc(100vh - 110px);object-fit:contain;border-radius:10px;background:#fff}
.bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;max-width:96vw}
.cap{max-width:60vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.9}
button,a{font:inherit;color:#fff;background:rgba(255,255,255,.16);border:0;border-radius:999px;padding:6px 14px;cursor:pointer;text-decoration:none}
button:hover,a:hover{background:rgba(255,255,255,.28)}
button:focus-visible,a:focus-visible{outline:2px solid #fff;outline-offset:2px}
.close{background:#fff;color:#111827;font-weight:600}.close:hover{background:#e5e7eb}
.pg{display:flex;flex-direction:column;width:min(100%,1400px);height:100%;background:#fff;border-radius:12px;overflow:hidden;color:#111827}
.pg header{display:flex;align-items:center;gap:10px;padding:8px 12px;background:#f3f4f6;border-bottom:1px solid #e5e7eb}
.pg h2{flex:1;margin:0;font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pg .close{background:#111827;color:#fff}.pg .close:hover{background:#374151}
.pg iframe{flex:1;width:100%;border:0;background:#fff}
.pg p{margin:0;padding:16px;color:#4b5563}
@media (prefers-reduced-motion:no-preference){.lb{animation:f .12s ease-out}@keyframes f{from{opacity:0}to{opacity:1}}}
`;

const https = (u: string) => /^(https:\/\/|\/(?!\/)|blob:|data:image\/)/i.test(u);

/** Show `pictures` in a viewer starting at `index`. Returns a function that closes it. */
export function openLightbox(pictures: Picture[], index = 0, doc: Document = document): () => void {
  const list = pictures.filter((p) => p && typeof p.src === "string" && https(p.src));
  if (!list.length) return () => {};
  let at = Math.min(Math.max(0, index), list.length - 1);
  const before = doc.activeElement as HTMLElement | null;

  const host = doc.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  const style = doc.createElement("style");
  style.textContent = CSS;
  const overlay = doc.createElement("div");
  overlay.className = "lb";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Picture viewer");
  const stage = doc.createElement("div");
  stage.className = "stage";
  const img = doc.createElement("img");
  img.referrerPolicy = "no-referrer";
  const bar = doc.createElement("div");
  bar.className = "bar";
  const mk = (label: string, text: string, cls = ""): HTMLButtonElement => {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.setAttribute("aria-label", label);
    if (cls) b.className = cls;
    return b;
  };
  const prev = mk("Previous picture", "‹");
  const next = mk("Next picture", "›");
  const cap = doc.createElement("span");
  cap.className = "cap";
  const open = doc.createElement("a");
  open.target = "_blank";
  open.rel = "noopener noreferrer";
  open.textContent = "Open original";
  const close = mk("Close", "Close", "close");
  const many = list.length > 1;
  bar.append(...(many ? [prev, cap, next] : [cap]), open, close);
  stage.append(img, bar);
  overlay.append(stage);
  root.append(style, overlay);

  const show = () => {
    const p = list[at]!;
    img.src = p.src;
    img.alt = p.alt ?? "";
    cap.textContent = (p.alt ?? "") + (many ? `${p.alt ? " " : ""}(${at + 1} of ${list.length})` : "");
    open.href = p.src;
  };
  const step = (by: number) => { at = (at + by + list.length) % list.length; show(); };

  let closed = false;
  const shut = () => {
    if (closed) return;
    closed = true;
    doc.removeEventListener("keydown", onKey, true);
    host.remove();
    before?.focus?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); }
    else if (many && e.key === "ArrowRight") step(1);
    else if (many && e.key === "ArrowLeft") step(-1);
    else if (e.key === "Tab") {
      // Keep focus inside the viewer.
      const items = [...root.querySelectorAll<HTMLElement>("button,a")].filter((x) => !x.hidden);
      const first = items[0], last = items[items.length - 1];
      const active = root.activeElement as HTMLElement | null;
      if (e.shiftKey && active === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first?.focus(); }
    }
  };
  overlay.addEventListener("click", (e) => { if (e.target === overlay || e.target === stage) shut(); });
  close.addEventListener("click", shut);
  prev.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
  doc.addEventListener("keydown", onKey, true);
  show();
  doc.body.append(host);
  close.focus();
  return shut;
}

export interface Page {
  html: string;
  title?: string;
}

/** Show an interactive page full screen. It runs in the same sandbox as in the chat: no way back to your page, nothing loaded from the
 *  network, no way to send itself elsewhere. Esc, the Close button or a click outside closes it. Returns a function that closes it. */
export function openPage(page: Page, doc: Document = document): () => void {
  if (!page || typeof page.html !== "string" || !page.html.trim()) return () => {};
  const before = doc.activeElement as HTMLElement | null;
  const host = doc.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  const style = doc.createElement("style");
  style.textContent = CSS;
  const overlay = doc.createElement("div");
  overlay.className = "lb";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", page.title || "Page viewer");
  const box = doc.createElement("div");
  box.className = "pg";
  const head = doc.createElement("header");
  const heading = doc.createElement("h2");
  heading.textContent = page.title || "Interactive view";
  const close = doc.createElement("button");
  close.type = "button";
  close.className = "close";
  close.textContent = "Close";
  head.append(heading, close);
  box.append(head, createSandboxFrame(doc, page.html, page.title ?? "", true));
  overlay.append(box);
  root.append(style, overlay);

  let closed = false;
  const shut = () => {
    if (closed) return;
    closed = true;
    doc.removeEventListener("keydown", onKey, true);
    host.remove();
    before?.focus?.();
  };
  // Keys typed inside the page's own frame never reach here; Esc works from the Close button, or after clicking outside the frame.
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); } };
  overlay.addEventListener("click", (e) => { if (e.target === overlay) shut(); });
  close.addEventListener("click", shut);
  doc.addEventListener("keydown", onKey, true);
  doc.body.append(host);
  close.focus();
  return shut;
}
