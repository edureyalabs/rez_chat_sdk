# @rezonnence/chat

Put a chat with your Rezonnence **executive agent** inside your own site or app. Replies are composed of text, pictures, interactive pages (charts, animations) and files, and the chat draws all of it. Your API key stays on your server.

```
browser ──(your login)──▶ your server route ──(API key)──▶ Rezonnence
chat UI                   createChatHandler                executive agent
```

The full guide, written for developers and coding agents, is served by the API itself: `https://api.rezonnence.com/v1/api/guide`.

## Server (one route)

```ts
// Next.js: app/api/rezonnence/[...path]/route.ts
import { createChatHandler } from "@rezonnence/chat/server";

export const { GET, POST } = createChatHandler({
  apiKey: process.env.REZONNENCE_API_KEY!,
  user: async (request) => (await getSession(request))?.user.email,   // your own login
});
```

Express and other Node servers: `app.use("/api/rezonnence", toNodeHandler(createChatHandler({ … })))`.

## Browser

```tsx
import { RezonnenceChat } from "@rezonnence/chat/react";
<div style={{ height: 640 }}><RezonnenceChat endpoint="/api/rezonnence" title="Ask the assistant" /></div>
```

```js
import { mountChat } from "@rezonnence/chat";   // or the script tag: https://cdn.jsdelivr.net/npm/@rezonnence/chat@1/dist/chat.js → RezonnenceChat.mount
mountChat(element, { endpoint: "/api/rezonnence", colorScheme: "auto", theme: { accent: "#ff6600" } });
```

Draw messages inside your own components: `renderMessage(message, { fileUrl: client.fileUrl })`.

### The working animation, in your own UI

While the agent works, the chat shows a small drawing that suits the work (searching, reading, writing, running code) beside the agent's own note ("Running code (step 2 of 3)…"). It is exported, so a UI of your own can use the same one instead of copying it. The note is the `status` of the reply as it streams (`reply.status`, or the `{ status }` event).

```tsx
import { Working } from "@rezonnence/chat/react";
{busy && <Working note={reply.status} />}      // no note yet: "Working on it…"
```

```js
import { renderWorking, WORKING_CSS } from "@rezonnence/chat";   // script tag: RezonnenceChat.renderWorking, RezonnenceChat.WORKING_CSS
const style = document.createElement("style"); style.textContent = WORKING_CSS; document.head.append(style);   // once
list.append(renderWorking(document, note));                                                                    // replace it as the note changes
```

`workingGlyph(note)` gives just the drawing as SVG markup (for any framework, inside an element with the class `rz-glyph`), and `workingKind(note)` says which drawing a note gets. The colours follow `--rz-muted` and `--rz-fg` when you set them, otherwise the surrounding text; reduced-motion settings are respected.

## Security

- The key is only ever in `createChatHandler`. The browser never sees it and never says who it is: the person's email comes from `user()`.
- State-changing routes refuse other sites (JSON content type, a custom header, `Origin` and `Sec-Fetch-Site` checks).
- The agent's interactive page runs in a sandboxed frame: no same-origin, no network, no storage, no navigation. Markdown is built as DOM nodes, never as HTML.

## Develop

```
npm install
npm test          # markdown safety, sandbox, server handler, node adapter, chat UI
npm run build     # dist/ and the script-tag bundle
```

`npm run build` also copies `dist/chat.js` and `dist/chat.js.map` into `../rezobedb/app/static/sdk/` when that repository sits beside this one. Commit that change in `rezobedb` when you release.

`node scripts/smoke.mjs` checks a live agent end to end (see the top of the file for the environment variables).

## Links

- Rezonnence: <https://rezonnence.com>
- Source and issues: <https://github.com/edureyalabs/rez_chat_sdk>
- Integration guide for developers and coding agents: <https://api.rezonnence.com/v1/api/guide>

## Licence

MIT. Copyright (c) 2026 Rezonnence (Parasync Technologies Pvt Ltd). See `LICENSE`. This package is only the client and server glue: using it needs an executive agent and API key from Rezonnence.

