import "./App.css";
import Sidebar from "./Sidebar.jsx";
import ChatWindow from "./ChatWindow.jsx";
import { MyContext } from "./MyContext.jsx";
import { useRef, useState, useEffect } from "react";
import { v1 as uuidv1 } from "uuid";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import API_URL from "./api.js";

function readTheme() {
  try {
    return localStorage.getItem("nexora-theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function App() {
  const [prompt, setPrompt] = useState("");
  const [currThreadId, setCurrThreadId] = useState(() => uuidv1());
  const [prevChat, setPrevChat] = useState([]);
  const [newChat, setNewChat] = useState(true);
  const [allThreads, setAllThreads] = useState([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [theme, setTheme] = useState(readTheme);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState("general");
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const cancelGenerationRef = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("nexora-theme", theme);
    } catch {
      // Theme still works for this session when storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        const response = await fetch(`${API_URL}/api/auth/me`, { credentials: "include" });
        if (response.ok) {
          const data = await response.json();
          setUser(data.user);
        } else {
          setUser(null);
        }
      } catch (error) {
        console.error("Authentication check failed:", error);
        setUser(null);
      } finally {
        setAuthChecked(true);
      }
    };
    checkAuth();
  }, []);

  const providerValue = {
    prompt,
    setPrompt,
    currThreadId,
    setCurrThreadId,
    prevChat,
    setPrevChat,
    newChat,
    setNewChat,
    allThreads,
    setAllThreads,
    isSidebarOpen,
    setIsSidebarOpen,
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    isStreaming,
    setIsStreaming,
    cancelGenerationRef,
    theme,
    setTheme,
    settingsOpen,
    setSettingsOpen,
    settingsSection,
    setSettingsSection,
    user,
    setUser,
    authChecked,
  };

  return (
    <BrowserRouter>
      <MyContext.Provider value={providerValue}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route
            path="/"
            element={
              <div className={`app ${isSidebarCollapsed ? "app-collapsed" : ""}`}>
                <Sidebar />
                {isSidebarOpen && (
                  <button
                    type="button"
                    className="sidebarBackdrop"
                    aria-label="Close sidebar"
                    onClick={() => setIsSidebarOpen(false)}
                  />
                )}
                <ChatWindow />
              </div>
            }
          />
        </Routes>
      </MyContext.Provider>
    </BrowserRouter>
  );
}

export default App;
