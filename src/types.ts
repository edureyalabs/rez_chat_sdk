/** A card under a reply's text. The text holds ⟦block:N⟧ where card N belongs. Cards of a type you do not know can be ignored. */
export type Card =
  | { type: "images"; images: { url?: string; file_id?: string; caption?: string }[] }
  | { type: "html"; title?: string; html: string }
  | { type: "files"; files: { id: string; name: string; mime: string; size: number }[] }
  | { type: string; [key: string]: unknown };

export interface Message {
  id: number | string;
  role: "user" | "assistant";
  /** Markdown. */
  content: string;
  blocks: Card[];
  created_at?: string;
  /** Set on a reply that is still being written, and on a message not yet saved. */
  pending?: boolean;
  failed?: boolean;
}

export interface SessionSummary {
  session_id: string;
  title: string;
  started_at: string;
  last_at: string;
  message_count: number;
}

/** What the owner set under Profile in the console. Use it for your own header and empty state; the chat reads it by itself. */
export interface AgentProfile {
  handle: string;
  name: string;
  /** The short description. */
  description: string;
  bio: string;
  /** The picture (https), or null when the agent has none. */
  avatar_url: string | null;
}

/** What a reply streams, one event at a time. */
export type StreamEvent =
  | { user_message: number }
  | { status: string }
  | { delta: string }
  | { block: Card }
  | { retract: string }
  | { done: true; message_id: number | null }
  | { error: string };

export class ChatError extends Error {
  /** The HTTP status, or 0 when the server could not be reached. */
  status: number;
  /** True when the server had accepted the message and the connection was lost while the reply was coming: it is still being written and saved. */
  sent: boolean;
  constructor(message: string, status: number, sent = false) {
    super(message);
    this.status = status;
    this.sent = sent;
  }
}
