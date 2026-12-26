import assert from "node:assert/strict";
import { test } from "node:test";
import { renderMarkdown } from "../src/markdown.ts";
import { browser } from "./dom.ts";

const dom = browser();
const html = (md: string) => {
  const box = dom.window.document.createElement("div");
  box.append(renderMarkdown(md, dom.window.document));
  return box;
};

test("what an agent writes is never parsed as HTML", () => {
  const box = html(`<script>alert(1)</script> <img src=x onerror=alert(1)> <b>x</b>\n\n<iframe src="javascript:alert(1)"></iframe>`);
  assert.equal(box.querySelector("script, img, iframe, b"), null);
  assert.match(box.textContent ?? "", /<script>alert\(1\)<\/script>/);
});

test("links: only https, http, mailto and tel become links", () => {
  const box = html(`[a](https://x.test/p?q=1) [b](javascript:alert(1)) [c](data:text/html,x) [d](mailto:me@x.test) [e](//evil.test) [f](JaVaScRiPt:alert(1))`);
  const links = [...box.querySelectorAll("a")].map((a) => a.getAttribute("href"));
  assert.deepEqual(links, ["https://x.test/p?q=1", "mailto:me@x.test"]);
  assert.match(box.textContent ?? "", /b.*c.*e.*f/);
  for (const a of box.querySelectorAll("a")) assert.equal(a.rel, "noopener noreferrer nofollow");
});

test("a picture in the text is only its description", () => {
  const box = html("![a chart](https://x.test/c.png) and ![](https://x.test/d.png)");
  assert.equal(box.querySelector("img"), null);
  assert.match(box.textContent ?? "", /a chart/);
});

test("emphasis, code, headings, lists, quotes, rules and tables", () => {
  const box = html([
    "# Title", "", "Some **bold**, *italic*, ~~gone~~ and `code <b>`.", "",
    "- one", "- two", "  - nested", "", "1. first", "2. second", "", "> quoted **text**", "", "---", "",
    "| Item | Price |", "|---|---|", "| Tea | 10 |", "| Cake | 25 |", "", "```js", "if (a < b) { x(); }", "```",
  ].join("\n"));
  assert.equal(box.querySelector("h3")?.textContent, "Title");
  assert.equal(box.querySelector("strong")?.textContent, "bold");
  assert.equal(box.querySelector("em")?.textContent, "italic");
  assert.equal(box.querySelector("del")?.textContent, "gone");
  assert.equal(box.querySelector("p code")?.textContent, "code <b>");
  assert.equal(box.querySelectorAll("ul > li").length, 3);
  assert.equal(box.querySelectorAll("ul ul > li").length, 1);
  assert.equal(box.querySelectorAll("ol > li").length, 2);
  assert.equal(box.querySelector("blockquote strong")?.textContent, "text");
  assert.ok(box.querySelector("hr"));
  assert.equal(box.querySelectorAll("table th").length, 2);
  assert.equal(box.querySelectorAll("table tbody tr").length, 2);
  assert.equal(box.querySelector("pre code")?.textContent, "if (a < b) { x(); }");
});

test("words that only look like markup are left alone", () => {
  const box = html("snake_case_name and 2 * 3 * 4 and a_b_ c, file_name.txt, https://x.test/a_b_c.");
  assert.equal(box.querySelector("em"), null);
  assert.equal(box.querySelector("a")?.getAttribute("href"), "https://x.test/a_b_c");
  assert.match(box.textContent ?? "", /snake_case_name/);
});

test("a bare address becomes a link without the sentence's full stop", () => {
  const a = html("See https://x.test/docs. Then go.").querySelector("a");
  assert.equal(a?.getAttribute("href"), "https://x.test/docs");
});

test("an escaped character is literal, and unclosed markup is text", () => {
  const box = html("\\*not bold\\* and **never closed and `no end");
  assert.equal(box.querySelector("strong, em, code"), null);
  assert.match(box.textContent ?? "", /\*not bold\*/);
});

test("very deep or long input finishes", () => {
  const nested = "*".repeat(5000) + "x" + "*".repeat(5000);
  const t = Date.now();
  html(nested + "\n" + "> ".repeat(200) + "deep\n" + "- a\n".repeat(2000));
  assert.ok(Date.now() - t < 3000, "took too long");
});
