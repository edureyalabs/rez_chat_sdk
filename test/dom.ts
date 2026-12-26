import { JSDOM } from "jsdom";

/** A browser-like document for the tests. */
export function browser() {
  const dom = new JSDOM("<!doctype html><html><body><div id='app' style='height:600px'></div></body></html>", { url: "https://site.test/", pretendToBeVisual: true });
  const g = globalThis as Record<string, unknown>;
  g.window = dom.window;
  g.document = dom.window.document;
  g.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
  return dom;
}
