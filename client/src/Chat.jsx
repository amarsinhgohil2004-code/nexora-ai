import "./Chat.css";
import { useContext, useEffect, useRef, useState } from "react";
import { MyContext } from "./MyContext.jsx";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import nexoraLogo from "./assets/nexora-logo.png";
import "highlight.js/styles/github-dark.css";

function CopyablePre({ children }) {
  const [copied, setCopied] = useState(false);
  const text = String(children?.props?.children || "").replace(/\n$/, "");
  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1300);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="codeBlockWrap">
      <button type="button" className="copyCodeButton" onClick={copyCode} aria-label="Copy code" title="Copy code">
        <i className={`fa-regular ${copied ? "fa-circle-check" : "fa-copy"}`} />{copied ? "Copied" : "Copy code"}
      </button>
      <pre>{children}</pre>
    </div>
  );
}

const markdownComponents = {
  a: ({ href, children, ...props }) => (
    <a href={href} target="_blank" rel="noreferrer" {...props}>{children}</a>
  ),
  pre: CopyablePre,
};

function AssistantAvatar() {
  return <img className="assistantAvatar" src="/nexora-icon.png" alt="Nexora AI" />;
}

function ChatMessage({ message, isLastAssistant, onRegenerate }) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";
  const isStreaming = message.status === "streaming";
  const timestamp = message.timestamp && !Number.isNaN(new Date(message.timestamp).getTime())
    ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(message.timestamp))
    : "";
  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.content || "");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  return (
    <article className={`messageRow ${isUser ? "messageRow-user" : "messageRow-assistant"}`}>
      {!isUser && <AssistantAvatar />}
      <div className="messageContent">
        {isUser ? (
          <div className="userMessage">{message.content}</div>
        ) : (
          <>
            {message.content ? (
              <div className="assistantMessage">
                <ReactMarkdown rehypePlugins={[rehypeHighlight]} components={markdownComponents}>
                  {message.content}
                </ReactMarkdown>
                {isStreaming && <span className="streamCursor" aria-hidden="true" />}
              </div>
            ) : isStreaming ? (
              <div className="thinkingLabel"><span className="thinkingDots"><i /><i /><i /></span>Thinking</div>
            ) : null}
            {message.error && <p className="messageError">{message.error}</p>}
            {!isStreaming && (message.content || message.error) && (
              <div className="messageActions">
                {message.content && (
                  <button type="button" onClick={copyMessage} aria-label="Copy response" title="Copy response">
                    <i className={`fa-regular ${copied ? "fa-circle-check" : "fa-copy"}`} />
                    <span>{copied ? "Copied" : "Copy"}</span>
                  </button>
                )}
                {isLastAssistant && (
                  <button type="button" onClick={onRegenerate} aria-label="Regenerate response" title="Regenerate response">
                    <i className="fa-solid fa-rotate-right" /><span>Regenerate</span>
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {timestamp && <time className="messageTimestamp" dateTime={new Date(message.timestamp).toISOString()}>{timestamp}</time>}
      </div>
    </article>
  );
}

export default function Chat({ onRegenerate }) {
  const { newChat, prevChat, setPrompt } = useContext(MyContext);
  const scrollRef = useRef(null);
  const shouldFollow = useRef(true);

  useEffect(() => {
    const scrollNode = scrollRef.current;
    if (scrollNode && shouldFollow.current) scrollNode.scrollTop = scrollNode.scrollHeight;
  }, [prevChat]);

  const updateScrollState = () => {
    const scrollNode = scrollRef.current;
    if (scrollNode) {
      shouldFollow.current = scrollNode.scrollHeight - scrollNode.scrollTop - scrollNode.clientHeight < 140;
    }
  };

  const lastAssistantIndex = [...prevChat].map((item) => item.role).lastIndexOf("assistant");
  const suggestions = [
    { icon: "fa-lightbulb", text: "Help me think through an idea" },
    { icon: "fa-code", text: "Help me write or understand code" },
    { icon: "fa-pen-nib", text: "Draft something clear and concise" },
  ];

  return (
    <main className="chatScroll" ref={scrollRef} onScroll={updateScrollState} aria-live="polite">
      {newChat && prevChat.length === 0 ? (
        <div className="welcomeScreen">
          <img className="welcomeLogo" src={nexoraLogo} alt="Nexora AI" />
          <p className="eyebrow">CHAT · CREATE · INNOVATE</p>
          <h1>What’s on your mind?</h1>
          <p className="welcomeCopy">Ask a question, explore an idea, or make something useful.</p>
          <div className="suggestionGrid">
            {suggestions.map(({ icon, text }) => (
              <button className="suggestionCard" key={text} type="button" onClick={() => setPrompt(text)}>
                <i className={`fa-solid ${icon}`} />
                <span>{text}</span>
                <i className="fa-solid fa-arrow-up-right-from-square suggestionArrow" />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="conversation">
          {prevChat.map((message, index) => (
            <ChatMessage
              key={`${message.timestamp || "local"}-${index}-${message.role}`}
              message={message}
              isLastAssistant={index === lastAssistantIndex}
              onRegenerate={() => onRegenerate(message)}
            />
          ))}
        </div>
      )}
      <div className="scrollAnchor" />
    </main>
  );
}
