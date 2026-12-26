import assert from "node:assert/strict";
import { test } from "node:test";
import { renderCard, renderMessage } from "../src/render.ts";
import { POLICY, sandboxDocument } from "../src/sandbox.ts";
import { browser } from "./dom.ts";

const dom = browser();
const doc = dom.window.document;
const fileUrl = (id: string) => `/api/rz/files/${id}`;
const png = { type: "images", images: [{ file_id: "f1", caption: "Sales" }, { url: "https://cdn.test/a.png", caption: "A" }, { url: "http://insecure.test/b.png" }, { url: "javascript:alert(1)" }] };

test("cards sit where the text places them, and the rest follow", () => {
  const m = renderMessage({ role: "assistant", content: "Before\n\n⟦block:1⟧\n\nAfter ⟦block:0⟧", blocks: [png, { type: "html", title: "Chart", html: "<p>x</p>" }, { type: "files", files: [{ id: "f2", name: "r.pdf", mime: "application/pdf", size: 2048 }] }] }, { fileUrl, document: doc });
  const kids = [...m.querySelector(".rz-bubble")!.children].map((c) => c.className.split(" ")[0]);
  assert.deepEqual(kids, ["rz-text", "rz-page", "rz-text", "rz-images", "rz-files"]);   // the files card was never placed: at the end
});

test("pictures: a file by its id through the server, https addresses only", () => {
  const imgs = [...renderCard(png as never, { fileUrl, document: doc })!.querySelectorAll("img")].map((i) => i.getAttribute("src"));
  assert.deepEqual(imgs, ["/api/rz/files/f1", "https://cdn.test/a.png"]);
  assert.equal(renderCard({ type: "images", images: [{ file_id: "f1" }] }, { document: doc }), null);   // no way to open a file: nothing is drawn
});

test("files are links to the server's route with their size", () => {
  const files = renderCard({ type: "files", files: [{ id: "f2", name: "<b>r</b>.pdf", mime: "application/pdf", size: 3 * 1048576 }] }, { fileUrl, document: doc })!;
  const a = files.querySelector("a")!;
  assert.equal(a.getAttribute("href"), "/api/rz/files/f2");
  assert.equal(a.querySelector(".rz-file-name")!.textContent, "<b>r</b>.pdf");   // text, not markup
  assert.equal(a.querySelector(".rz-file-size")!.textContent, "3.0 MB");
});

test("an interactive page is only ever in a sandboxed frame with a closed policy", () => {
  const page = renderCard({ type: "html", title: "T", html: `<meta http-equiv="refresh" content="0;url=https://evil.test"><meta http-equiv="Content-Security-Policy" content="default-src *"><script>1</script>` }, { document: doc })!;
  const frame = page.querySelector("iframe")!;
  assert.equal(frame.getAttribute("sandbox"), "allow-scripts");   // never allow-same-origin, allow-top-navigation, allow-popups or allow-forms
  assert.equal(frame.getAttribute("referrerpolicy"), "no-referrer");
  const src = frame.srcdoc;
  assert.ok(src.indexOf(POLICY) > 0 && src.indexOf(POLICY) < src.indexOf("<script>1</script>"), "the policy comes first");
  assert.ok(!/refresh|default-src \*/i.test(src.replace(POLICY, "")), "the page cannot refresh itself or loosen the policy");
  assert.match(POLICY, /default-src 'none'/);
  assert.ok(!/connect-src|frame-src|img-src [^;]*https/.test(POLICY), "nothing may be loaded or sent anywhere");
});

test("a page that sends its frame elsewhere is taken down", () => {
  const page = renderCard({ type: "html", title: "T", html: "<p>x</p>" }, { document: doc })!;
  doc.body.append(page);
  const frame = page.querySelector("iframe")!;
  frame.dispatchEvent(new dom.window.Event("load"));
  assert.ok(page.querySelector("iframe"));
  frame.dispatchEvent(new dom.window.Event("load"));   // a second load: it navigated
  assert.equal(page.querySelector("iframe"), null);
  assert.match(page.textContent ?? "", /closed/);
});

test("the frame's height follows its page, within bounds, and only from that frame", () => {
  const page = renderCard({ type: "html", title: "", html: "<p>x</p>" }, { document: doc })!;
  doc.body.append(page);
  const frame = page.querySelector("iframe")!;
  const id = /"rz","id"|id:("[^"]+")/.exec(frame.srcdoc)?.[1] ?? "";
  const tell = (data: unknown, source: unknown) => dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data, source: source as Window }));
  Object.defineProperty(frame, "contentWindow", { value: { me: true } });
  tell({ rz: "h", id: JSON.parse(id), h: 400 }, frame.contentWindow);
  assert.equal(frame.style.height, "400px");
  tell({ rz: "h", id: JSON.parse(id), h: 99999 }, frame.contentWindow);
  assert.equal(frame.style.height, "720px");
  tell({ rz: "h", id: JSON.parse(id), h: 1 }, frame.contentWindow);
  assert.equal(frame.style.height, "80px");
  tell({ rz: "h", id: JSON.parse(id), h: 300 }, { other: true });      // another window: ignored
  assert.equal(frame.style.height, "80px");
  tell({ rz: "h", id: "nope", h: 300 }, frame.contentWindow);           // another card: ignored
  tell({ rz: "h", id: JSON.parse(id), h: "300" }, frame.contentWindow); // not a number: ignored
  assert.equal(frame.style.height, "80px");
  assert.ok(sandboxDocument("x", "i").includes("parent.postMessage"));
});

test("a user's words are text, never markup", () => {
  const m = renderMessage({ role: "user", content: "<img src=x onerror=alert(1)>", blocks: [] }, { document: doc });
  assert.equal(m.querySelector("img"), null);
  assert.equal(m.textContent, "<img src=x onerror=alert(1)>");
});

test("openLightbox shows only safe picture addresses", async () => {
  const { openLightbox } = await import("../src/lightbox.ts");
  const doc = (await import("./dom.ts")).browser().window.document;
  const count = () => [...doc.body.children].filter((n) => n.shadowRoot?.querySelector(".lb")).length;
  assert.equal(typeof openLightbox([{ src: "javascript:alert(1)" }, { src: "http://x.test/a.png" }], 0, doc), "function");
  assert.equal(count(), 0, "nothing safe to show, so nothing opens");
  const close = openLightbox([{ src: "https://x.test/a.png", alt: "A" }, { src: "data:image/png;base64,AAAA" }], 5, doc);
  assert.equal(count(), 1);
  close();
  assert.equal(count(), 0);
  close();
});
