import { useEffect, useRef, type CSSProperties } from "react";
import { mountChat, type Chat, type ChatOptions } from "./chat.ts";

export type RezonnenceChatProps = ChatOptions & { className?: string; style?: CSSProperties };

/** The chat as a React component. It fills its container: give it a height. */
export function RezonnenceChat({ className, style, ...options }: RezonnenceChatProps) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(options);
  latest.current = options;
  // The chat is made once per endpoint and chat; other options are read when it is made.
  useEffect(() => {
    if (!box.current) return;
    const chat: Chat = mountChat(box.current, latest.current);
    return () => chat.destroy();
  }, [options.endpoint, options.sessionId]);
  return <div ref={box} className={className} style={{ height: "100%", ...style }} />;
}

export { Working } from "./working-react.ts";
export type { WorkingProps } from "./working-react.ts";
