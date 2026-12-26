import { test } from "node:test";
import assert from "node:assert/strict";
import { CSS } from "../src/styles.ts";

// A wide table must scroll in its wrapper. The bubble sets overflow-wrap:anywhere, which lets cells break at any letter and so lets the
// table shrink to any width: it would squeeze its columns and never scroll. The table has to opt out and keep its natural width.
test("a table keeps its natural width and scrolls sideways", () => {
  const table = CSS.match(/\.rz-text table\{[^}]*\}/)?.[0] ?? "";
  assert.match(table, /width:max-content/);
  assert.match(table, /min-width:100%/);
  assert.match(table, /overflow-wrap:normal/);
  assert.match(CSS.match(/\.rz-table\{[^}]*\}/)?.[0] ?? "", /overflow-x:auto/);
  assert.match(CSS.match(/\.rz-text th\{[^}]*\}/)?.[0] ?? CSS, /white-space:nowrap/);
});
