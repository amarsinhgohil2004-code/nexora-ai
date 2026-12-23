import "./ChatWindow.css";
import { MyContext } from "./MyContext.jsx";
import { lazy, Suspense, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import API_URL from "./api.js";
import SettingsDialog from "./SettingsDialog.jsx";

const assistantErrorMessage = "I couldn’t finish that response. You can try again.";
const Chat = lazy(() => import("./Chat.jsx"));

async function readErrorResponse(response) {
  try {
    const data = await response.json();
    return data.error || "Nexora couldn’t complete that request. Please try again.";
  } catch {
    return "Nexora couldn’t complete that request. Please try again.";
  }
}

export default function ChatWindow() {
  const {
    prompt,
    setPrompt,
    currThreadId,
    prevChat,
    setPrevChat,
    setNewChat,
    isSidebarOpen,
    setIsSidebarOpen,
    setIsSidebarCollapsed,
    isStreaming,
    setIsStreaming,
    cancelGenerationRef,
    allThreads,
    setAllThreads,
    theme,
    setTheme,
    setSettingsOpen,
    setSettingsSection,
    user,
    authChecked,
    setUser,
  } = useContext(MyContext);
  const [profileOpen, setProfileOpen] = useState(false);
  const [showLoginPrompt, setShowLoginPrompt] = useState(false);
  const textareaRef = useRef(null);
  const activeControllerRef = useRef(null);
  const activeThreadRef = useRef(currThreadId);
  const navigate = useNavigate();

  const cancelGeneration = useCallback(() => {
    const controller = activeControllerRef.current;
    if (!controller) return;
    activeControllerRef.current = null;
    controller.abort();
    setIsStreaming(false);
  }, [setIsStreaming]);

  useEffect(() => {
    cancelGenerationRef.current = cancelGeneration;
    return () => {
      cancelGenerationRef.current = null;
      activeControllerRef.current?.abort();
    };
  }, [cancelGenerationRef, cancelGeneration]);

  useEffect(() => {
    activeThreadRef.current = currThreadId;
  }, [currThreadId]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
    }
  }, [prompt]);

  const updateAssistant = (threadId, update) => {
    if (activeThreadRef.current !== threadId) return;
    setPrevChat((current) => {
      const next = [...current];
      const index = [...next].map((item) => item.role).lastIndexOf("assistant");
      if (index < 0) return current;
      next[index] = update(next[index]);
      return next;
    });
  };

  const runChat = async ({ message, regenerate = false }) => {
    const cleanMessage = message.trim();
    if (!cleanMessage || isStreaming) return;
    if (!authChecked) return;
    if (!user) {
      setShowLoginPrompt(true);
      return;
    }

    const targetThreadId = currThreadId;
    const controller = new AbortController();
    activeControllerRef.current = controller;
    setIsStreaming(true);
    setNewChat(false);
    setPrompt("");

    if (regenerate) {
      updateAssistant(targetThreadId, (assistant) => ({
        ...assistant,
        content: "",
        error: "",
        status: "streaming",
      }));
    } else {
      setPrevChat((current) => {
        const base = [...current];
        const latest = base.at(-1);
        if (latest?.role === "user") {
          base.pop();
        } else if (latest?.role === "assistant" && ["error", "cancelled"].includes(latest.status) && base.at(-2)?.role === "user") {
          base.splice(-2);
        }
        return [
          ...base,
          { role: "user", content: cleanMessage, timestamp: new Date().toISOString() },
          { role: "assistant", content: "", status: "streaming", timestamp: new Date().toISOString() },
        ];
      });
    }

    const existingTitle = allThreads.find((thread) => thread.threadId === targetThreadId)?.title;
    setAllThreads((threads) => [
      { threadId: targetThreadId, title: existingTitle || cleanMessage.slice(0, 100), updatedAt: new Date().toISOString() },
      ...threads.filter((thread) => thread.threadId !== targetThreadId),
    ]);

    let receivedDone = false;
    try {
      const response = await fetch(`${API_URL}/api/chat`, {
        method: "POST",
        credentials: "include",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ threadId: targetThreadId, message: cleanMessage, regenerate }),
      });

      if (!response.ok) throw new Error(await readErrorResponse(response));
      if (!response.body) throw new Error("Your browser could not read the response stream.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() || "";

        for (const event of events) {
          const data = event.split(/\r?\n/).filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trim()).join("\n");
          if (!data) continue;
          let payload;
          try {
            payload = JSON.parse(data);
          } catch {
            continue;
          }

          if (payload.type === "delta" && typeof payload.text === "string") {
            updateAssistant(targetThreadId, (assistant) => ({ ...assistant, content: assistant.content + payload.text }));
          } else if (payload.type === "done") {
            receivedDone = true;
            updateAssistant(targetThreadId, (assistant) => {
              const complete = { ...assistant };
              delete complete.status;
              return complete;
            });
          } else if (payload.type === "error") {
            throw new Error(payload.message || assistantErrorMessage);
          }
        }
      }

      if (!receivedDone) throw new Error("The response stream ended early. Please try again.");
    } catch (error) {
      if (activeThreadRef.current === targetThreadId) {
        const wasCancelled = error.name === "AbortError";
        updateAssistant(targetThreadId, (assistant) => ({
          ...assistant,
          error: wasCancelled ? "Generation stopped." : (error.message || assistantErrorMessage),
          status: wasCancelled ? "cancelled" : "error",
        }));
      }
      if (error.name !== "AbortError") console.error("Chat API error:", error);
    } finally {
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null;
        setIsStreaming(false);
      }
    }
  };

  const submitPrompt = () => runChat({ message: prompt });

  const regenerateResponse = () => {
    const lastUser = [...prevChat].reverse().find((message) => message.role === "user");
    if (lastUser) runChat({ message: lastUser.content, regenerate: true });
  };

  const handleLogout = async () => {
    cancelGeneration();
    try {
      await fetch(`${API_URL}/api/auth/logout`, { method: "POST", credentials: "include" });
    } catch (error) {
      console.error("Logout error:", error);
    } finally {
      setUser(null);
      setAllThreads([]);
      setPrevChat([]);
      setProfileOpen(false);
      setSettingsOpen(false);
      navigate("/login");
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitPrompt();
    }
  };

  const activeTitle = allThreads.find((thread) => thread.threadId === currThreadId)?.title;

  return (
    <section className="chatWindow">
      <header className="navbar">
        <button
          type="button"
          className="menuButton"
          onClick={() => {
            setIsSidebarCollapsed(false);
            setIsSidebarOpen(!isSidebarOpen);
          }}
          aria-label="Toggle chat history"
        >
          <i className="fa-solid fa-bars" />
        </button>

        <div className="navbarTitle">
          <img className="navbarLogoIcon" src="/nexora-icon.png" alt="" />
          <span className="brandName">Nexora <span>AI</span></span>
          {activeTitle && !isSidebarOpen && <span className="activeChatTitle">/ {activeTitle}</span>}
        </div>

        <div className="navbarActions">
          <button
            type="button"
            className="iconButton settingsHeaderButton"
            onClick={() => { setSettingsSection("general"); setSettingsOpen(true); }}
            aria-label="Open settings"
            title="Settings"
          ><i className="fa-solid fa-gear" /></button>
          <button
            type="button"
            className="iconButton themeButton"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          >
            <i className={`fa-regular ${theme === "dark" ? "fa-sun" : "fa-moon"}`} />
          </button>
          {authChecked && !user ? (
            <>
              <button className="authNavButton" type="button" onClick={() => navigate("/login")}>Log in</button>
              <button className="authNavButton registerNavButton" type="button" onClick={() => navigate("/register")}>Create account</button>
            </>
          ) : user ? (
            <div className="profileWrap">
              <button type="button" className="profileButton" onClick={() => setProfileOpen(!profileOpen)} aria-label="Open account menu">
                {(user.name || user.email || "N").slice(0, 1).toUpperCase()}
              </button>
              {profileOpen && (
                <div className="profileMenu">
                  <div className="profileMenuUser"><strong>{user.name}</strong><span>{user.email}</span></div>
                  <button type="button" onClick={handleLogout}><i className="fa-solid fa-arrow-right-from-bracket" />Log out</button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </header>

      <Suspense fallback={<div className="chatLoading" aria-label="Loading conversation"><img src="/nexora-icon.png" alt="" /><span>Preparing your workspace</span></div>}>
        <Chat onRegenerate={regenerateResponse} />
      </Suspense>

      <div className="composerDock">
        <div className="chatInput">
          <div className="composerBox">
            <textarea
              ref={textareaRef}
              rows={1}
              maxLength={12000}
              placeholder="Message Nexora…"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={handleKeyDown}
              aria-label="Message Nexora AI"
              disabled={isStreaming}
            />
            {isStreaming ? (
              <button type="button" className="sendButton stopButton" onClick={cancelGeneration} aria-label="Stop generating" title="Stop generating">
                <i className="fa-solid fa-stop" />
              </button>
            ) : (
              <button
                type="button"
                className="sendButton"
                onClick={submitPrompt}
                disabled={!prompt.trim()}
                aria-label="Send message"
                title="Send message"
              >
                <i className="fa-solid fa-arrow-up" />
              </button>
            )}
          </div>
          <div className="composerFooter">
            <span>{isStreaming ? "Nexora is writing…" : "Enter to send · Shift + Enter for a new line"}</span>
            <span>Nexora can make mistakes. Check important details.</span>
          </div>
        </div>
      </div>

      {showLoginPrompt && (
        <div className="loginPromptOverlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setShowLoginPrompt(false)}>
          <div className="loginPrompt" role="dialog" aria-modal="true" aria-labelledby="login-prompt-title">
            <button className="closePrompt" type="button" onClick={() => setShowLoginPrompt(false)} aria-label="Close">×</button>
          <img className="guestPromptLogo" src="/nexora-icon.png" alt="" />
            <h3 id="login-prompt-title">Make room for better ideas</h3>
            <p>Log in or create an account to start a conversation with Nexora.</p>
            <button type="button" onClick={() => navigate("/login")}>Log in</button>
            <button type="button" onClick={() => navigate("/register")}>Create account</button>
          </div>
        </div>
      )}
      <SettingsDialog onLogout={handleLogout} />
    </section>
  );
}
