/**
 * An agent's interactive page is written by a model, so it is never trusted. It is shown in a frame that has
 *  - no way back to your page: no same-origin (so no cookies, storage or parent access) and no top navigation or popups;
 *  - a policy that lets it load nothing from the network: no scripts, styles, images or requests from anywhere else, so it
 *    cannot send anything out. Everything it needs is inside the page itself;
 *  - no way to send its frame elsewhere: if it navigates, it is taken down.
 */

export const POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'";
export const MIN_HEIGHT = 80;
export const MAX_HEIGHT = 720;

/** The page as a document: the policy first, then the agent's page, then a note of its height to the card. */
export function sandboxDocument(html: string, id: string): string {
  // A page cannot loosen its own policy or send itself away with a <meta>.
  const page = html.replace(/<meta[^>]+http-equiv\s*=\s*["']?(refresh|content-security-policy)[^>]*>/gi, "");
  const size = `(function(){var s=function(){parent.postMessage({rz:"h",id:${JSON.stringify(id)},h:document.documentElement.scrollHeight},"*")};new ResizeObserver(s).observe(document.documentElement);addEventListener("load",s);s()})()`;
  return (
    `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0}body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111827;padding:8px}</style></head>` +
    `<body>${page}<script>${size}</script></body></html>`
  );
}

let counter = 0;

/** A sandboxed frame showing the page. If the page tries to send its frame elsewhere, the frame is replaced by a note.
 *  `fill`: the frame fills the space it is put in (the full-screen viewer) instead of growing to the page's own height (capped). */
export function createSandboxFrame(doc: Document, html: string, title: string, fill = false): HTMLIFrameElement {
  const view = doc.defaultView;
  const id = `rz${++counter}${Math.random().toString(36).slice(2, 8)}`;
  const frame = doc.createElement("iframe");
  frame.className = "rz-frame";
  frame.title = title || "Interactive view";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("loading", "lazy");
  frame.style.height = fill ? "100%" : "160px";
  frame.srcdoc = sandboxDocument(html, id);
  let loads = 0;
  frame.addEventListener("load", () => {
    loads++;
    if (loads > 1) {
      const note = doc.createElement("p");
      note.className = "rz-note";
      note.textContent = "This page tried to open another address, so it was closed.";
      frame.replaceWith(note);
      stop();
    }
  });
  const hear = (e: MessageEvent) => {
    const d = e.data as { rz?: string; id?: string; h?: unknown } | null;
    // Only this frame, and only a number.
    if (fill || !d || d.rz !== "h" || d.id !== id || e.source !== frame.contentWindow || typeof d.h !== "number") return;
    frame.style.height = `${Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(d.h)))}px`;
  };
  const stop = () => view?.removeEventListener("message", hear);
  view?.addEventListener("message", hear);
  // When the card leaves the page, stop listening.
  const watch = new (view as unknown as typeof globalThis).MutationObserver(() => {
    if (!frame.isConnected && loads > 0) { stop(); watch.disconnect(); }
  });
  if (view?.document?.documentElement) watch.observe(view.document.documentElement, { childList: true, subtree: true });
  return frame;
}
