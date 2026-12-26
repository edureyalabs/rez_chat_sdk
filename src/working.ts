/** The "it is working on it" line: a small drawing that moves to suit the kind of work, and the agent's own note
 *  ("Running code (step 2 of 3)…"). The notes come from the platform, so these words are the ones it uses. */

/** The drawing for a kind of work. */
export type WorkingKind = "think" | "search" | "read" | "write" | "send" | "code";
type Kind = WorkingKind;

/** Which drawing suits a note ("Running code (step 2 of 3)…" is `code`). Anything it does not recognise is `think`. */
export function kindOf(note: string): Kind {
  if (/search|looking|find/i.test(note)) return "search";
  if (/running|code|script/i.test(note) && !/form|book/i.test(note)) return "code";
  if (/together|putting|writ|compos|creat|build|generat/i.test(note)) return "write";
  if (/read|check|request|open/i.test(note)) return "read";
  if (/send|pass|ask/i.test(note)) return "send";
  return "think";
}

// Fixed markup written here, never built from any text we receive.
const OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
const GLYPH: Record<Kind, string> = {
  think: `${OPEN}<circle cx="12" cy="12" r="7" stroke-width="1.2" opacity=".35"/><g class="g-orbit"><circle cx="12" cy="5" r="2.6" fill="#10b981" stroke="none"/><circle cx="18.06" cy="15.5" r="2.6" fill="#0ea5e9" stroke="none"/><circle cx="5.94" cy="15.5" r="2.6" fill="#f59e0b" stroke="none"/></g></svg>`,
  search: `${OPEN}<g class="g-search"><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/></g></svg>`,
  read: `${OPEN}<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h4" opacity=".6"/><path d="M7 9h10" class="g-scan" stroke="#34d399" stroke-width="2.2"/></svg>`,
  write: `${OPEN}<path d="M5 20h14" class="g-ink" pathLength="1"/><g class="g-pencil"><path d="m15 4 4 4L9 18l-5 1 1-5z"/></g></svg>`,
  send: `${OPEN}<g class="g-fly"><path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/></g></svg>`,
  code: `${OPEN}<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/><path d="m13.5 6.5-3 11" class="g-code" stroke="#10b981" stroke-width="2.2"/></svg>`,
};

export const WORKING_CSS = `
.rz-working{display:flex;align-items:center;gap:8px;color:var(--rz-muted,#6b7280);font-size:14px}
.rz-glyph{display:grid;place-items:center;width:22px;height:22px;flex:none;color:var(--rz-fg,currentColor)}.rz-glyph svg{width:22px;height:22px}
.g-search,.g-scan,.g-pencil,.g-fly,.g-code,.g-ink{transform-box:fill-box;transform-origin:center}
.g-orbit{transform-box:view-box;transform-origin:12px 12px;animation:g-orbit 1.4s ease-in-out infinite}
.g-search{animation:g-search 2.4s ease-in-out infinite}.g-scan{animation:g-scan 1.6s ease-in-out infinite}
.g-pencil{animation:g-pencil 1.2s ease-in-out infinite}.g-ink{stroke-dasharray:1;animation:g-ink 1.2s ease-in-out infinite}
.g-fly{animation:g-fly 1.4s ease-in-out infinite}.g-code{animation:g-code 1.1s ease-in-out infinite}
@keyframes g-orbit{0%{transform:rotate(0) scale(1)}50%{transform:rotate(180deg) scale(.82)}100%{transform:rotate(360deg) scale(1)}}
@keyframes g-search{0%,100%{transform:translate(0,0)}25%{transform:translate(3px,-2px)}50%{transform:translate(0,-3px)}75%{transform:translate(-3px,0)}}
@keyframes g-scan{0%,100%{transform:translateY(0);opacity:0}15%,85%{opacity:1}50%{transform:translateY(9px);opacity:1}}
@keyframes g-pencil{0%,100%{transform:translate(-3px,1px) rotate(-4deg)}50%{transform:translate(3px,-1px) rotate(4deg)}}
@keyframes g-ink{0%{stroke-dashoffset:1}60%,100%{stroke-dashoffset:0}}
@keyframes g-fly{0%{transform:translate(-4px,4px);opacity:0}25%,75%{opacity:1}100%{transform:translate(4px,-4px);opacity:0}}
@keyframes g-code{0%,100%{transform:translateX(-2px);opacity:.45}50%{transform:translateX(2px);opacity:1}}
@media (prefers-reduced-motion:reduce){.g-orbit,.g-search,.g-scan,.g-pencil,.g-ink,.g-fly,.g-code{animation:none}}
`;

/** The drawing as SVG markup, for any framework (set it as the inner HTML of an element with the class `rz-glyph`). It is fixed markup written
 *  here: nothing from `note` ever reaches it, the note only picks which drawing. Needs WORKING_CSS to move. */
export function workingGlyph(note?: string): string {
  return GLYPH[kindOf(note ?? "")];
}

/** The working line for a note (or the default when there is none yet). Its text is set as text, never as markup. */
export function renderWorking(doc: Document, note?: string): HTMLElement {
  const row = doc.createElement("div");
  row.className = "rz-working";
  row.setAttribute("role", "status");
  const glyph = doc.createElement("span");
  glyph.className = "rz-glyph";
  const holder = doc.createElement("template");
  holder.innerHTML = workingGlyph(note);
  glyph.append(holder.content);
  const text = doc.createElement("span");
  text.textContent = note || "Working on it…";
  row.append(glyph, text);
  return row;
}
