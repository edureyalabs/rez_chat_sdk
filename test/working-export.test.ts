import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import * as pkg from "../src/index.ts";
import { Working } from "../src/working-react.ts";

// An app with its own chat UI must be able to use the working animation: it has to be in the package, not only inside the chat.
test("the working animation is exported for your own UI", () => {
  for (const name of ["renderWorking", "workingGlyph", "workingKind", "WORKING_CSS"]) assert.ok(name in pkg, `${name} is exported`);
  assert.equal(pkg.workingKind("Running code (step 2 of 3)…"), "code");
  assert.equal(pkg.workingKind("Planning the steps…"), "think");
  assert.equal(pkg.workingKind("Looking at the data…"), "search");
  assert.match(pkg.workingGlyph("Running code…"), /g-code/);
  assert.match(pkg.WORKING_CSS, /@keyframes g-orbit/);
  assert.doesNotMatch(pkg.WORKING_CSS, /var\(--rz-muted\)/, "standalone: the colour variables have fallbacks");
  const doc = new JSDOM("").window.document;
  const row = pkg.renderWorking(doc, "<b>x</b> Fixing a problem");
  assert.equal(row.querySelector("span:last-child")?.textContent, "<b>x</b> Fixing a problem", "the note is text, never markup");
  assert.equal(row.querySelector("b"), null);
});

test("the React Working line: the note, the drawing, the styles", () => {
  type El = { type: string; props: { className?: string; role?: string; children?: unknown; dangerouslySetInnerHTML?: { __html: string } } };
  const parts = (el: El) => el.props.children as (El | null)[];
  const el = Working({ note: "Reading your request…" }) as El;
  assert.equal(el.props.role, "status");
  assert.equal(el.props.className, "rz-working");
  const [style, glyph, text] = parts(el);
  assert.equal(style?.type, "style");
  assert.match(String(glyph?.props.dangerouslySetInnerHTML?.__html), /g-scan/);   // "reading" has its own drawing
  assert.equal(text?.props.children, "Reading your request…");
  const plain = Working({ css: false, className: "mine" }) as El;
  assert.equal(plain.props.className, "rz-working mine");
  assert.equal(parts(plain)[0], null);                                              // no style element
  assert.equal(parts(plain)[2]?.props.children, "Working on it…");
});
