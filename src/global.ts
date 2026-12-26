// The script-tag build: <script src=".../v1/api/sdk/chat.js"></script>, then RezonnenceChat.mount(element, { endpoint }).
import { mountChat } from "./chat.ts";
import { createClient } from "./client.ts";
import { renderMarkdown } from "./markdown.ts";
import { openLightbox, openPage } from "./lightbox.ts";
import { renderCard, renderMessage } from "./render.ts";
import { renderWorking, WORKING_CSS } from "./working.ts";

(globalThis as unknown as { RezonnenceChat: unknown }).RezonnenceChat = { mount: mountChat, createClient, renderMessage, renderCard, renderMarkdown, openLightbox, openPage, renderWorking, WORKING_CSS };
