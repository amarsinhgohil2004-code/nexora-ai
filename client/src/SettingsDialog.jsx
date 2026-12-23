import "./SettingsDialog.css";
import { useContext, useEffect, useState } from "react";
import { v1 as uuidv1 } from "uuid";
import API_URL from "./api.js";
import { MyContext } from "./MyContext.jsx";

const categoryLabels = {
  personal: "Personal",
  preference: "Preference",
  interest: "Interest",
  skill: "Skill",
  project: "Project",
  other: "Other",
};

async function requestJson(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "That request could not be completed.");
  return data;
}

export default function SettingsDialog({ onLogout }) {
  const {
    settingsOpen,
    setSettingsOpen,
    settingsSection,
    setSettingsSection,
    theme,
    setTheme,
    user,
    setUser,
    allThreads,
    setAllThreads,
    setCurrThreadId,
    setPrevChat,
    setNewChat,
    setPrompt,
    cancelGenerationRef,
  } = useContext(MyContext);
  const userId = user?.id || user?._id || null;
  const [memorySnapshot, setMemorySnapshot] = useState(null);
  const currentMemorySnapshot = memorySnapshot?.userId === userId ? memorySnapshot : null;
  const memoryEnabled = currentMemorySnapshot?.enabled ?? user?.memoryEnabled !== false;
  const memories = currentMemorySnapshot?.memories || [];
  const loadingMemories = Boolean(userId && !currentMemorySnapshot);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("other");
  const [editingId, setEditingId] = useState(null);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setSettingsOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [settingsOpen, setSettingsOpen]);

  useEffect(() => {
    if (!settingsOpen || !userId) return undefined;
    let active = true;
    requestJson("/api/memory")
      .then((data) => {
        if (!active) return;
        setMemorySnapshot({ userId, enabled: data.enabled, memories: data.memories || [] });
        setUser((current) => current ? { ...current, memoryEnabled: data.enabled } : current);
      })
      .catch((fetchError) => {
        if (!active) return;
        setMemorySnapshot({ userId, enabled: memoryEnabled, memories: [] });
        setError(fetchError.message);
      });
    return () => { active = false; };
  }, [settingsOpen, userId, memoryEnabled, setUser]);

  if (!settingsOpen) return null;

  const close = () => setSettingsOpen(false);

  const toggleMemory = async (enabled) => {
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const data = await requestJson("/api/memory/settings", {
        method: "PATCH",
        body: JSON.stringify({ enabled }),
      });
      setMemorySnapshot((snapshot) => snapshot?.userId === userId ? { ...snapshot, enabled: data.enabled } : snapshot);
      setUser((current) => current ? { ...current, memoryEnabled: data.enabled } : current);
      setNotice(data.enabled ? "Memory is on for future conversations." : "Memory is off. Existing memories are kept until you clear them.");
    } catch (fetchError) {
      setError(fetchError.message);
    } finally {
      setWorking(false);
    }
  };

  const saveMemory = async (event) => {
    event.preventDefault();
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const path = editingId ? `/api/memory/${editingId}` : "/api/memory";
      const data = await requestJson(path, {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify({ content, category }),
      });
      setMemorySnapshot((snapshot) => snapshot?.userId === userId ? {
        ...snapshot,
        memories: [data.memory, ...snapshot.memories.filter((memory) => memory._id !== data.memory._id && memory._id !== editingId)],
      } : snapshot);
      setContent("");
      setCategory("other");
      setEditingId(null);
      setNotice("Memory saved.");
    } catch (fetchError) {
      setError(fetchError.message);
    } finally {
      setWorking(false);
    }
  };

  const startEditing = (memory) => {
    setEditingId(memory._id);
    setContent(memory.content);
    setCategory(memory.category);
    setError("");
    setNotice("");
  };

  const deleteMemory = async (memoryId) => {
    setWorking(true);
    setError("");
    try {
      await requestJson(`/api/memory/${memoryId}`, { method: "DELETE" });
      setMemorySnapshot((snapshot) => snapshot?.userId === userId ? {
        ...snapshot,
        memories: snapshot.memories.filter((memory) => memory._id !== memoryId),
      } : snapshot);
      if (editingId === memoryId) { setEditingId(null); setContent(""); }
      setNotice("Memory deleted.");
    } catch (fetchError) {
      setError(fetchError.message);
    } finally {
      setWorking(false);
    }
  };

  const clearMemories = async () => {
    if (!window.confirm("Delete all saved memories? This cannot be undone.")) return;
    setWorking(true);
    setError("");
    try {
      await requestJson("/api/memory", { method: "DELETE" });
      setMemorySnapshot((snapshot) => snapshot?.userId === userId ? { ...snapshot, memories: [] } : snapshot);
      setEditingId(null);
      setContent("");
      setNotice("All saved memories were deleted.");
    } catch (fetchError) {
      setError(fetchError.message);
    } finally {
      setWorking(false);
    }
  };

  const clearConversationHistory = async () => {
    if (!window.confirm("Delete all conversations from your account? This cannot be undone.")) return;
    setWorking(true);
    setError("");
    try {
      await requestJson("/api/thread", { method: "DELETE" });
      cancelGenerationRef.current?.();
      setAllThreads([]);
      setPrevChat([]);
      setPrompt("");
      setNewChat(true);
      setCurrThreadId(uuidv1());
      setNotice("Conversation history cleared.");
    } catch (fetchError) {
      setError(fetchError.message);
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="settingsOverlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <section className="settingsDialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="settingsHeader">
          <div><p className="settingsEyebrow">YOUR WORKSPACE</p><h2 id="settings-title">Settings</h2></div>
          <button type="button" className="settingsClose" onClick={close} aria-label="Close settings"><i className="fa-solid fa-xmark" /></button>
        </header>
        <div className="settingsLayout">
          <nav className="settingsNav" aria-label="Settings sections">
            <button type="button" className={settingsSection === "general" ? "selected" : ""} onClick={() => { setSettingsSection("general"); setError(""); setNotice(""); }}><i className="fa-solid fa-sliders" />General</button>
            <button type="button" className={settingsSection === "memory" ? "selected" : ""} onClick={() => { setSettingsSection("memory"); setError(""); setNotice(""); }}><i className="fa-solid fa-brain" />Memory</button>
            <button type="button" className={settingsSection === "account" ? "selected" : ""} onClick={() => { setSettingsSection("account"); setError(""); setNotice(""); }}><i className="fa-regular fa-user" />Account</button>
          </nav>

          <div className="settingsContent">
            {error && <p className="settingsNotice settingsNotice-error" role="alert">{error}</p>}
            {notice && <p className="settingsNotice" role="status">{notice}</p>}

            {settingsSection === "general" && (
              <div className="settingsSection">
                <h3>Appearance</h3>
                <p className="settingsDescription">Choose how Nexora looks on this device.</p>
                <div className="settingCard">
                  <div><strong>Theme</strong><span>Saved for your next visit.</span></div>
                  <div className="themeChoice" role="group" aria-label="Color theme">
                    <button type="button" className={theme === "light" ? "selected" : ""} onClick={() => setTheme("light")}><i className="fa-regular fa-sun" />Light</button>
                    <button type="button" className={theme === "dark" ? "selected" : ""} onClick={() => setTheme("dark")}><i className="fa-regular fa-moon" />Dark</button>
                  </div>
                </div>
                <h3 className="settingsSubheading">Conversation history</h3>
                <div className="settingCard settingCard-danger">
                  <div><strong>Clear all conversations</strong><span>{allThreads.length} saved conversation{allThreads.length === 1 ? "" : "s"} will be removed.</span></div>
                  <button type="button" className="secondaryDangerButton" disabled={working || allThreads.length === 0} onClick={clearConversationHistory}>Clear history</button>
                </div>
              </div>
            )}

            {settingsSection === "memory" && (
              <div className="settingsSection">
                <h3>Long-term memory</h3>
                <p className="settingsDescription">Nexora can remember useful details across chats. You can review, edit, or remove anything it saves.</p>
                <div className="settingCard memoryToggleCard">
                  <div><strong>Memory {memoryEnabled ? "on" : "off"}</strong><span>{memoryEnabled ? "Relevant saved facts may be used in future chats." : "Saved facts stay private and are not used in chats."}</span></div>
                  <label className="settingsSwitch"><input type="checkbox" checked={memoryEnabled} disabled={working || !user} onChange={(event) => toggleMemory(event.target.checked)} /><span aria-hidden="true" /></label>
                </div>
                {!user && <p className="settingsDescription">Sign in to manage personal memory.</p>}
                {user && (memoryEnabled || editingId) && (
                  <form className="memoryEditor" onSubmit={saveMemory}>
                    <label htmlFor="memory-content">{editingId ? "Edit memory" : "Add a memory"}</label>
                    <textarea id="memory-content" value={content} maxLength={400} onChange={(event) => setContent(event.target.value)} placeholder="For example: I prefer concise answers." />
                    <div className="memoryEditorActions">
                      <select aria-label="Memory category" value={category} onChange={(event) => setCategory(event.target.value)}>
                        {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                      <button className="settingsPrimaryButton" type="submit" disabled={working || !content.trim()}>{editingId ? "Save changes" : "Add memory"}</button>
                      {editingId && <button type="button" className="settingsTextButton" onClick={() => { setEditingId(null); setContent(""); }}>Cancel</button>}
                    </div>
                  </form>
                )}
                <div className="memoryListHeader"><h3>Saved memories</h3><button type="button" className="settingsTextButton memoryClearButton" disabled={working || memories.length === 0} onClick={clearMemories}>Clear all</button></div>
                {loadingMemories ? <p className="settingsDescription">Loading memories…</p> : memories.length ? (
                  <ul className="memoryList">
                    {memories.map((memory) => (
                      <li className="memoryItem" key={memory._id}>
                        <div className="memoryItemText"><span>{categoryLabels[memory.category] || "Other"}</span><p>{memory.content}</p></div>
                        <div className="memoryItemActions">
                          <button type="button" disabled={working} onClick={() => startEditing(memory)} aria-label="Edit memory" title="Edit"><i className="fa-solid fa-pen" /></button>
                          <button type="button" disabled={working} onClick={() => deleteMemory(memory._id)} aria-label="Delete memory" title="Delete"><i className="fa-regular fa-trash-can" /></button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : <p className="memoryEmpty">No saved memories yet. You can add one here or ask Nexora to remember something in a chat.</p>}
              </div>
            )}

            {settingsSection === "account" && (
              <div className="settingsSection">
                <h3>Account</h3>
                <p className="settingsDescription">Your Nexora account details.</p>
                {user ? (
                  <>
                    <div className="accountDetails"><div><span>Name</span><strong>{user.name}</strong></div><div><span>Email</span><strong>{user.email}</strong></div></div>
                    <button type="button" className="settingsLogoutButton" onClick={onLogout}><i className="fa-solid fa-arrow-right-from-bracket" />Log out</button>
                  </>
                ) : <p className="settingsDescription">You are browsing as a guest.</p>}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
