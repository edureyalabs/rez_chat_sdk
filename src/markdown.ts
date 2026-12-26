/**
 * Markdown as DOM nodes, built only with createElement and text nodes: nothing the agent writes is ever parsed as HTML,
 * so there is no markup it could inject. Links are limited to https, http, mailto and tel; a picture in the text is only
 * its description (pictures come as cards).
 */

const SAFE_LINK = /^(https?:\/\/|mailto:|tel:)[^\s]*$/i;
const MAX_DEPTH = 4;

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  return node;
}

// What opens an inline span, tried at each position; the first that matches wins.
const SPANS: { re: RegExp; make: (m: RegExpExecArray, doc: Document, depth: number) => Node | null }[] = [
  {
    re: /^`([^`\n]+)`/,
    make: (m, doc) => { const c = el(doc, "code"); c.textContent = m[1] ?? ""; return c; },
  },
  {
    re: /^!\[([^\]\n]*)\]\(([^)\s]*)\)/,
    make: (m, doc) => doc.createTextNode(m[1] ?? ""),
  },
  {
    re: /^\[([^\]\n]+)\]\(([^)\s]+)\)/,
    make: (m, doc, depth) => {
      const href = m[2] ?? "";
      if (!SAFE_LINK.test(href)) return doc.createTextNode(m[1] ?? "");
      const a = el(doc, "a");
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer nofollow";
      a.append(inline(m[1] ?? "", doc, depth + 1));
      return a;
    },
  },
  {
    re: /^(\*\*|__)(?=\S)([\s\S]+?)(?<=\S)\1/,
    make: (m, doc, depth) => { const s = el(doc, "strong"); s.append(inline(m[2] ?? "", doc, depth + 1)); return s; },
  },
  {
    re: /^~~(?=\S)([\s\S]+?)(?<=\S)~~/,
    make: (m, doc, depth) => { const s = el(doc, "del"); s.append(inline(m[1] ?? "", doc, depth + 1)); return s; },
  },
  {
    re: /^\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![*\w])/,
    make: (m, doc, depth) => { const s = el(doc, "em"); s.append(inline(m[1] ?? "", doc, depth + 1)); return s; },
  },
  {
    re: /^_(?=[^\s_])([^_\n]+?)(?<=\S)_(?![_\w])/,
    make: (m, doc, depth) => { const s = el(doc, "em"); s.append(inline(m[1] ?? "", doc, depth + 1)); return s; },
  },
  {
    re: /^https?:\/\/[^\s<]*[^\s<.,;:!?)\]'"]/i,
    make: (m, doc) => {
      const a = el(doc, "a");
      a.href = m[0];
      a.target = "_blank";
      a.rel = "noopener noreferrer nofollow";
      a.textContent = m[0];
      return a;
    },
  },
];

/** A run of text with its emphasis, code and links. */
function inline(text: string, doc: Document, depth = 0): DocumentFragment {
  const out = doc.createDocumentFragment();
  if (depth > MAX_DEPTH) {
    out.append(doc.createTextNode(text));
    return out;
  }
  let plain = "";
  const flush = () => {
    if (plain) out.append(doc.createTextNode(plain));
    plain = "";
  };
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    // A backslash makes the next character literal.
    if (rest[0] === "\\" && rest.length > 1 && /[\\`*_{}\[\]()#+\-.!~|]/.test(rest[1] ?? "")) {
      plain += rest[1];
      i += 2;
      continue;
    }
    let hit: { node: Node | null; length: number } | null = null;
    // Spans can only start where a word does not continue (so snake_case and 2*3 are left alone).
    if (/[`\[!*_~h]/.test(rest[0] ?? "")) {
      for (const span of SPANS) {
        const m = span.re.exec(rest);
        if (m && !((rest[0] === "h" || rest[0] === "_") && i > 0 && /\w/.test(text[i - 1] ?? ""))) {
          hit = { node: span.make(m, doc, depth), length: m[0].length };
          break;
        }
      }
    }
    if (hit && hit.node) {
      flush();
      out.append(hit.node);
      i += hit.length;
    } else {
      plain += rest[0];
      i += 1;
    }
  }
  flush();
  return out;
}

/** Lines of text with a line break between them. */
function lines(text: string, doc: Document): DocumentFragment {
  const out = doc.createDocumentFragment();
  text.split("\n").forEach((line, n) => {
    if (n) out.append(el(doc, "br"));
    out.append(inline(line.trim(), doc));
  });
  return out;
}

const FENCE = /^```\s*([\w+-]*)\s*$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const BULLET = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const startsBlock = (line: string) => FENCE.test(line) || HEADING.test(line) || RULE.test(line) || BULLET.test(line) || QUOTE.test(line);

function blocks(src: string, doc: Document, depth: number): DocumentFragment {
  const out = doc.createDocumentFragment();
  const rows = src.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  while (i < rows.length) {
    const line = rows[i] ?? "";
    if (!line.trim()) { i++; continue; }

    const fence = FENCE.exec(line.trim());
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < rows.length && !FENCE.test((rows[i] ?? "").trim())) body.push(rows[i++] ?? "");
      i++;
      const pre = el(doc, "pre");
      const code = el(doc, "code");
      code.textContent = body.join("\n");
      pre.append(code);
      out.append(pre);
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const h = el(doc, `h${Math.min(6, (heading[1] ?? "#").length + 2)}` as "h3");
      h.append(inline(heading[2] ?? "", doc));
      out.append(h);
      i++;
      continue;
    }

    if (RULE.test(line)) { out.append(el(doc, "hr")); i++; continue; }

    if (QUOTE.test(line) && depth < MAX_DEPTH) {
      const body: string[] = [];
      while (i < rows.length && QUOTE.test(rows[i] ?? "")) body.push(QUOTE.exec(rows[i++] ?? "")?.[1] ?? "");
      const q = el(doc, "blockquote");
      q.append(blocks(body.join("\n"), doc, depth + 1));
      out.append(q);
      continue;
    }

    if (BULLET.test(line)) {
      // Lists nest by indentation: a stack of the open lists and the indent each began at.
      const stack: { list: HTMLElement; indent: number; item: HTMLElement | null }[] = [];
      while (i < rows.length) {
        const m = BULLET.exec(rows[i] ?? "");
        if (!m) break;
        const indent = (m[1] ?? "").replace(/\t/g, "    ").length;
        const ordered = /\d/.test(m[2] ?? "");
        while (stack.length && indent < (stack.at(-1)?.indent ?? 0)) stack.pop();
        let top = stack.at(-1);
        if (!top || (indent > top.indent && depth + stack.length < MAX_DEPTH + 2)) {
          const list = el(doc, ordered ? "ol" : "ul");
          if (top?.item) top.item.append(list); else out.append(list);
          top = { list, indent, item: null };
          stack.push(top);
        }
        const item = el(doc, "li");
        item.append(inline(m[3] ?? "", doc));
        top.list.append(item);
        top.item = item;
        i++;
      }
      continue;
    }

    if (line.includes("|") && TABLE_RULE.test(rows[i + 1] ?? "") && !TABLE_RULE.test(line)) {
      const head = cells(line);
      i += 2;
      const table = el(doc, "table");
      const thead = el(doc, "thead");
      const hr = el(doc, "tr");
      for (const c of head) { const th = el(doc, "th"); th.append(inline(c, doc)); hr.append(th); }
      thead.append(hr);
      table.append(thead);
      const tbody = el(doc, "tbody");
      while (i < rows.length && (rows[i] ?? "").includes("|") && (rows[i] ?? "").trim()) {
        const tr = el(doc, "tr");
        for (const c of cells(rows[i++] ?? "")) { const td = el(doc, "td"); td.append(inline(c, doc)); tr.append(td); }
        tbody.append(tr);
      }
      table.append(tbody);
      const wrap = el(doc, "div", "rz-table");
      wrap.append(table);
      out.append(wrap);
      continue;
    }

    const para: string[] = [];
    while (i < rows.length && (rows[i] ?? "").trim() && (para.length === 0 || !startsBlock(rows[i] ?? ""))) para.push(rows[i++] ?? "");
    const p = el(doc, "p");
    p.append(lines(para.join("\n"), doc));
    out.append(p);
  }
  return out;
}

/** The Markdown of an agent's reply, as safe DOM. */
export function renderMarkdown(text: string, doc: Document = document): DocumentFragment {
  return blocks(text, doc, 0);
}
