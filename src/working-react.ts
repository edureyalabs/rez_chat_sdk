import { createElement } from "react";
import { WORKING_CSS, workingGlyph } from "./working.ts";

export type WorkingProps = { note?: string; css?: boolean; className?: string };

/**
 * The "working on it" line, for your own chat UI: a small drawing that suits the kind of work, and the agent's note beside it.
 * Show it while a reply is being written and pass it the latest `status` note (`reply.status` of a stream, or the `status` event);
 * with no note it says "Working on it…". It brings its own styles (pass `css={false}` if you add WORKING_CSS yourself, once) and
 * takes its colours from --rz-muted and --rz-fg when you set them, else from the surrounding text.
 */
export function Working({ note, css = true, className }: WorkingProps) {
  return createElement(
    "div",
    { className: className ? `rz-working ${className}` : "rz-working", role: "status" },
    css ? createElement("style", null, WORKING_CSS) : null,
    createElement("span", { className: "rz-glyph", dangerouslySetInnerHTML: { __html: workingGlyph(note) } }),
    createElement("span", null, note || "Working on it…"),
  );
}
