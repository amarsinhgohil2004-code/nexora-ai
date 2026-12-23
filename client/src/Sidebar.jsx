import "./Sidebar.css";
import { MyContext } from "./MyContext.jsx";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { v1 as uuidv1 } from "uuid";
import API_URL from "./api.js";
import nexoraLogo from "./assets/nexora-logo.png";

const groupForDate = (value) => {
  if (!value) return "Earlier";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Earlier";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const itemDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const daysAgo = Math.floor((today - itemDay) / 86400000);
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  if (daysAgo < 7) return "Previous 7 days";
  return "Earlier";
};

export default function Sidebar() {
  const {
    allThreads,
    setAllThreads,
    currThreadId,
    setNewChat,
    setPrompt,
    setCurrThreadId,
    setPrevChat,
    isSidebarOpen,
    setIsSidebarOpen,
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    cancelGenerationRef,
    setSettingsOpen,
    setSettingsSection,
    user,
    authChecked,
  } = useContext(MyContext);
  const [editingThreadId, setEditingThreadId] = useState(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const userId = user?.id || user?._id || user?.email;
  const threadLoadRef = useRef(0);

  useEffect(() => {
    if (!userId) {
      setAllThreads([]);
      return;
    }

    let active = true;
    fetch(`${API_URL}/api/thread`, { credentials: "include" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load conversations");
        if (active) setAllThreads(data.map(({ threadId, title, updatedAt }) => ({ threadId, title, updatedAt })));
      })
      .catch((fetchError) => {
        if (active && fetchError.name !== "AbortError") setError("Conversation history is unavailable right now.");
      });
    return () => { active = false; };
  }, [userId, setAllThreads]);

  const groupedThreads = useMemo(() => {
    const groups = new Map();
    const filtered = allThreads.filter((thread) => thread.title.toLocaleLowerCase().includes(searchTerm.trim().toLocaleLowerCase()));
    for (const thread of filtered) {
      const group = groupForDate(thread.updatedAt);
      groups.set(group, [...(groups.get(group) || []), thread]);
    }
    return [...groups.entries()];
  }, [allThreads, searchTerm]);

  const createNewChat = () => {
    threadLoadRef.current += 1;
    cancelGenerationRef.current?.();
    setNewChat(true);
    setPrompt("");
    setCurrThreadId(uuidv1());
    setPrevChat([]);
    setIsSidebarOpen(false);
    setError("");
  };

  const changeThread = async (threadId) => {
    if (threadId === currThreadId) {
      setIsSidebarOpen(false);
      return;
    }
    cancelGenerationRef.current?.();
    const loadId = ++threadLoadRef.current;
    setCurrThreadId(threadId);
    setPrevChat([]);
    setNewChat(false);
    setPrompt("");
    setIsSidebarOpen(false);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/thread/${threadId}`, { credentials: "include" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not open conversation");
      if (threadLoadRef.current === loadId) {
        const messages = data.message || [];
        if (messages.at(-1)?.role === "user") {
          messages.push({
            role: "assistant",
            content: "",
            status: "error",
            error: "This reply was interrupted. Try regenerating it.",
          });
        }
        setPrevChat(messages);
      }
    } catch (fetchError) {
      if (threadLoadRef.current === loadId) setError(fetchError.message || "Could not open conversation.");
    }
  };

  const deleteThread = async (event, threadId) => {
    event.stopPropagation();
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/thread/${threadId}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not delete conversation");
      setAllThreads((threads) => threads.filter((thread) => thread.threadId !== threadId));
      if (threadId === currThreadId) createNewChat();
    } catch (fetchError) {
      setError(fetchError.message || "Could not delete conversation.");
    }
  };

  const beginRename = (event, thread) => {
    event.stopPropagation();
    setEditingThreadId(thread.threadId);
    setEditingTitle(thread.title);
    setError("");
  };

  const saveRename = async (event, threadId) => {
    event.preventDefault();
    event.stopPropagation();
    const title = editingTitle.trim();
    if (!title || title.length > 100) {
      setError("Conversation titles can have up to 100 characters.");
      return;
    }
    try {
      const response = await fetch(`${API_URL}/api/thread/${threadId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not rename conversation");
      setAllThreads((threads) => threads.map((thread) => thread.threadId === threadId ? { ...thread, title: data.title } : thread));
      setEditingThreadId(null);
      setError("");
    } catch (fetchError) {
      setError(fetchError.message || "Could not rename conversation.");
    }
  };

  return (
    <aside className={`sidebar ${isSidebarOpen ? "sidebar-open" : ""} ${isSidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      <div className="sidebarMain">
        <div className="sidebarBrandRow">
          <div className="sidebarBrand">
            <img
              className={isSidebarCollapsed ? "sidebarLogo sidebarLogoIcon" : "sidebarLogo"}
              src={isSidebarCollapsed ? "/nexora-icon.png" : nexoraLogo}
              alt="Nexora AI"
            />
          </div>
          <button
            type="button"
            className="sidebarCollapse iconButton"
            onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <i className={`fa-solid ${isSidebarCollapsed ? "fa-angles-right" : "fa-angles-left"}`} />
          </button>
        </div>

        <button className="newChatButton" type="button" onClick={createNewChat} title="New conversation" aria-label="New conversation">
          <i className="fa-solid fa-plus" />
          {!isSidebarCollapsed && <><span>New conversation</span><kbd>⌘ K</kbd></>}
        </button>

        {!isSidebarCollapsed && <p className="historyLabel">YOUR CONVERSATIONS</p>}
        {!isSidebarCollapsed && allThreads.length > 0 && (
          <label className="historySearch">
            <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
            <input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search conversations" aria-label="Search conversations" />
            {searchTerm && <button type="button" onClick={() => setSearchTerm("")} aria-label="Clear search"><i className="fa-solid fa-xmark" /></button>}
          </label>
        )}
        <nav className="historyNav" aria-label="Conversation history">
          {groupedThreads.length > 0 ? (
            <ul className="history">
              {groupedThreads.map(([group, threads]) => (
                <li className="historyGroup" key={group}>
                  {!isSidebarCollapsed && <p className="historyGroupLabel">{group}</p>}
                  <ul className="historyGroupItems">
                    {threads.map((thread) => (
                      <li className={`historyItem ${thread.threadId === currThreadId ? "highlighted" : ""}`} key={thread.threadId}>
                        {editingThreadId === thread.threadId ? (
                          <form className="renameForm" onSubmit={(event) => saveRename(event, thread.threadId)}>
                            <input
                              autoFocus
                              maxLength={100}
                              value={editingTitle}
                              onChange={(event) => setEditingTitle(event.target.value)}
                              onKeyDown={(event) => event.key === "Escape" && setEditingThreadId(null)}
                              aria-label="Conversation title"
                            />
                            <button type="submit" aria-label="Save title"><i className="fa-solid fa-check" /></button>
                          </form>
                        ) : (
                          <>
                            <button
                              className="threadSelect"
                              type="button"
                              title={isSidebarCollapsed ? thread.title : undefined}
                              onClick={() => changeThread(thread.threadId)}
                            >
                              <i className="fa-regular fa-message threadIcon" />
                              {!isSidebarCollapsed && <span>{thread.title}</span>}
                              {!isSidebarCollapsed && thread.threadId === currThreadId && <i className="fa-solid fa-circle activeThreadDot" />}
                            </button>
                            {!isSidebarCollapsed && (
                              <div className="threadActions">
                                <button type="button" onClick={(event) => beginRename(event, thread)} aria-label={`Rename ${thread.title}`} title="Rename">
                                  <i className="fa-solid fa-pen" />
                                </button>
                                <button type="button" onClick={(event) => deleteThread(event, thread.threadId)} aria-label={`Delete ${thread.title}`} title="Delete">
                                  <i className="fa-regular fa-trash-can" />
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : allThreads.length > 0 ? (
            !isSidebarCollapsed && <p className="historyEmpty">No conversations match that search.</p>
          ) : authChecked && user && !error ? (
            !isSidebarCollapsed && <p className="historyEmpty">Your conversations will appear here.</p>
          ) : null}
        </nav>
        {error && !isSidebarCollapsed && <p className="sidebarError" role="status">{error}</p>}
      </div>

      <div className={`sidebarTools ${isSidebarCollapsed ? "sidebarTools-collapsed" : ""}`}>
        <button type="button" onClick={() => { setSettingsSection("memory"); setSettingsOpen(true); setIsSidebarOpen(false); }} title="Memory" aria-label="Memory settings">
          <i className="fa-solid fa-brain" /><span>Memory</span>
        </button>
        <button type="button" onClick={() => { setSettingsSection("general"); setSettingsOpen(true); setIsSidebarOpen(false); }} title="Settings" aria-label="Settings">
          <i className="fa-solid fa-gear" /><span>Settings</span>
        </button>
      </div>

      <div className="sidebarFooter">
        {user ? (
          <>
            <div className="sidebarUserAvatar">{(user.name || user.email || "N").slice(0, 1).toUpperCase()}</div>
            {!isSidebarCollapsed && <div className="sidebarUserText"><strong>{user.name}</strong><span>Personal workspace</span></div>}
            <span className="sidebarFooterStatus" aria-label="Signed in"><i className="fa-solid fa-circle" /></span>
          </>
        ) : (
          <>
            <div className="sidebarUserAvatar"><i className="fa-solid fa-sparkles" /></div>
            {!isSidebarCollapsed && <div className="sidebarUserText"><strong>Welcome to Nexora</strong><span>Sign in to keep your chats</span></div>}
          </>
        )}
      </div>
    </aside>
  );
}
