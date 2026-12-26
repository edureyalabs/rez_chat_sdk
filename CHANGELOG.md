# Changelog

Versions follow semantic versioning: a patch (1.0.x) fixes things, a minor (1.x.0) adds things without breaking anything, and a major (x.0.0) may change how it is used. Within a major version, your code keeps working.

## 1.3.0
- The working animation is now yours to use in your own chat UI. `renderWorking(document, note)` returns the line, `workingGlyph(note)` the drawing as SVG markup, `WORKING_CSS` its styles, and `workingKind(note)` says which drawing a note gets. In React: `import { Working } from "@rezonnence/chat/react"` and `<Working note={reply.status} />`. The script-tag build has `RezonnenceChat.renderWorking` and `RezonnenceChat.WORKING_CSS`. Nothing changes for `mountChat` or `<RezonnenceChat>`.
- Fix: a wide table scrolls sideways inside the message instead of squeezing its columns and breaking words in the middle. A table keeps its natural width, the header row stays on one line, and a long text cell wraps at a readable width.

## 1.2.0
- A working line in the reply while the agent works: a small drawing that moves to suit the kind of work, and the agent's own note ("Running code (step 2 of 3)…"). It replaces the three dots and the bar under the chat.
- Pictures size to their own shape: one is shown large, several as a tidy grid. A click opens a full-screen viewer (arrow keys, Esc, click outside). `lightbox: false` keeps plain links; `onImage(pictures, index)` lets you use your own modal; `openLightbox(pictures, index)` is exported for any other use.
- Interactive pages get an **Expand** button that opens the page full screen in the same sandbox (no way back to your page, nothing loaded from the network). `lightbox: false` removes it, `onPage({ html, title })` swaps in your own viewer, `openPage({ html, title })` is exported.

## 1.1.0
- The chat shows the agent's own picture, name and short description (from its Profile in the console) in its top bar, and introduces the agent in an empty chat. Turn it off with `agent: false`, or set `title` / `emptyText` to use your own words. `onAgent` gives you the profile for your own header.
- `client.agent()` and the server route `GET {mount}/agent`. `smoke.mjs` checks the profile too.

## 1.0.0
- First release: the server handler (`@rezonnence/chat/server`), the chat (`mount`, React component), `renderMessage`, `createClient`, and the script-tag build.
- `startWith: "latest"` reopens the person's most recent chat.
- MIT licence.
