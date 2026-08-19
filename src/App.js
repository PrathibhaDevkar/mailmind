import { useState, useEffect, useRef } from "react";

// The Groq key now lives server-side only (api/groq.js) — the browser
// never sees it. This calls our own serverless proxy instead of Groq
// directly, keeping the same request/response shape groq-sdk used.
async function callGroq(messages, maxCompletionTokens) {
  const res = await fetch("/api/groq", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, max_completion_tokens: maxCompletionTokens }),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const ACTIONS = [
  { id: "summarize", label: "Summarize Inbox", icon: "◈", query: "in:inbox", maxResults: 10, prompt: "Here is a JSON array of my recent emails. For each email, provide the exact id, sender name, subject, date, snippet, and a 1-sentence summary of the body. Return as JSON array with fields: id, from, subject, date, snippet, summary." },
  { id: "unread", label: "Unread Emails", icon: "●", query: "is:unread in:inbox", maxResults: 10, prompt: "Here is a JSON array of my UNREAD emails. For each, return as JSON: id, from, subject, date, snippet, summary (1 sentence)." },
  { id: "important", label: "Important", icon: "★", query: "is:important OR is:starred", maxResults: 10, prompt: "Here are my important/starred emails. Return up to 10 as JSON: id, from, subject, date, snippet, summary (1 sentence), priority (high/medium)." },
  { id: "action_needed", label: "Action Needed", icon: "⚡", query: "in:inbox", maxResults: 10, prompt: "Here are my latest emails. Identify any that require a response or action from the user. Return only those as JSON: id, from, subject, date, snippet, summary, action_required (string describing what to do)." },
];

// Groq's free tier shares one tokens-per-minute budget across every request.
// Parses a rate-limit error's own "try again in Ns" hint so the UI can show
// an accurate cooldown instead of a raw error dump.
function parseRetryAfterMs(errorMessage) {
  const match = String(errorMessage || "").match(/try again in ([\d.]+)s/i);
  return match ? Math.ceil(parseFloat(match[1]) * 1000) : null;
}

function isRateLimitError(e) {
  return e?.status === 429 || /rate_limit_exceeded|429/i.test(String(e?.message || ""));
}

// Cache each action's result client-side so re-opening a tab or re-clicking
// the same action doesn't re-spend Groq tokens on an unchanged inbox.
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_PREFIX = "mailmind_cache_";

function getCachedResult(actionId) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + actionId);
    if (!raw) return null;
    const { timestamp, emails } = JSON.parse(raw);
    if (Date.now() - timestamp > CACHE_TTL_MS) return null;
    return { emails, timestamp };
  } catch {
    return null;
  }
}

function setCachedResult(actionId, emails) {
  try {
    localStorage.setItem(CACHE_PREFIX + actionId, JSON.stringify({ timestamp: Date.now(), emails }));
  } catch {
    // localStorage unavailable/full — caching is a nice-to-have, fail silently
  }
}

function formatRelativeTime(timestamp) {
  const mins = Math.floor((Date.now() - timestamp) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

// Gmail's List-Unsubscribe header looks like: <https://...>, <mailto:...>
// Prefer the one-click https link when present, else fall back to mailto.
function extractUnsubscribeUrl(headerValue) {
  if (!headerValue) return null;
  const httpMatch = headerValue.match(/<(https?:[^>]+)>/i);
  if (httpMatch) return httpMatch[1];
  const mailtoMatch = headerValue.match(/<(mailto:[^>]+)>/i);
  return mailtoMatch ? mailtoMatch[1] : null;
}

// Models occasionally emit raw, unescaped control characters (literal
// newlines) inside JSON string values, which JSON.parse rejects outright
// even though the structure is otherwise complete. Built from char codes
// rather than a regex escape to avoid any ambiguity about which bytes match.
function stripRawControlChars(text) {
  let result = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    result += code < 32 ? " " : text[i];
  }
  return result;
}

// Groq's free tier caps tokens per request; parses whatever complete email
// objects it can salvage if the model's output gets cut off mid-array.
function parseEmailArray(text) {
  const start = text.indexOf("[");
  if (start === -1) return [];
  const candidate = stripRawControlChars(text.slice(start));
  try {
    return JSON.parse(candidate);
  } catch {
    const objects = [];
    let depth = 0;
    let objStart = -1;
    let inString = false;
    let escape = false;
    for (let i = 1; i < candidate.length; i++) {
      const ch = candidate[i];
      if (inString) {
        if (escape) escape = false;
        else if (ch === "\\") escape = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') { inString = true; continue; }
      if (ch === "{") {
        if (depth === 0) objStart = i;
        depth++;
      } else if (ch === "}") {
        depth = Math.max(0, depth - 1);
        if (depth === 0 && objStart !== -1) {
          try {
            objects.push(JSON.parse(candidate.slice(objStart, i + 1)));
          } catch {
            // skip a malformed object rather than failing the whole batch
          }
          objStart = -1;
        }
      }
    }
    return objects;
  }
}

const CHAT_SYSTEM = `You are an intelligent email assistant. You help the user manage their real Gmail inbox.
Always answer helpfully and concisely. Format responses in clean markdown.`;

function EmailCard({ email, index }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div
      className="email-card"
      style={{
        animationDelay: `${index * 60}ms`,
        cursor: "pointer",
      }}
      onClick={() => setExpanded(!expanded)}
    >
      <div className="card-header">
        <div className="sender-avatar">
          {(email.from || "?")[0].toUpperCase()}
        </div>
        <div className="card-meta">
          <div className="card-top">
            <span className="from">{email.from || "Unknown"}</span>
            <span className="date">{email.date ? new Date(email.date).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}</span>
          </div>
          <div className="subject">{email.subject || "(No subject)"}</div>
        </div>
        {email.priority === "high" && <span className="badge high">HIGH</span>}
        {email.action_required && <span className="badge action">ACTION</span>}
        {email.unsubscribe && <span className="badge newsletter">NEWSLETTER</span>}
      </div>
      <div className="summary">{email.summary || email.snippet}</div>
      {expanded && email.action_required && (
        <div className="action-pill">⚡ {email.action_required}</div>
      )}
      {expanded && email.unsubscribe && (
        <a
          className="unsub-link"
          href={email.unsubscribe}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
        >
          Unsubscribe ↗
        </a>
      )}
    </div>
  );
}

function TypingDots() {
  return (
    <div className="typing-dots">
      <span /><span /><span />
    </div>
  );
}

export default function EmailAgent() {
  const [googleToken, setGoogleToken] = useState(null);
  const [activeTab, setActiveTab] = useState("inbox");
  const [emails, setEmails] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadedAction, setLoadedAction] = useState(null);
  const [error, setError] = useState(null);
  const [chatMessages, setChatMessages] = useState([
    { role: "assistant", text: "Hi! I'm your AI email assistant. Ask me anything about your connected Gmail account!" }
  ]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownSecs, setCooldownSecs] = useState(0);
  const [cacheInfo, setCacheInfo] = useState(null);
  const chatEndRef = useRef(null);

  useEffect(() => {
    if (!cooldownUntil) return;
    const tick = () => {
      const remaining = Math.ceil((cooldownUntil - Date.now()) / 1000);
      if (remaining <= 0) {
        setCooldownUntil(0);
        setCooldownSecs(0);
      } else {
        setCooldownSecs(remaining);
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [cooldownUntil]);

  const handleGoogleLogin = () => {
    if (!window.google) {
      setError("Google SDK not loaded yet.");
      return;
    }
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: process.env.REACT_APP_GOOGLE_CLIENT_ID,
      scope: 'https://www.googleapis.com/auth/gmail.readonly',
      callback: (response) => {
        if (response.error) {
          setError(`Google Auth Error: ${response.error}`);
          return;
        }
        setGoogleToken(response.access_token);
        setError(null);
      },
    });
    client.requestAccessToken();
  };

  async function fetchRealEmails(query, maxResults) {
    const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
    url.searchParams.append('q', query);
    url.searchParams.append('maxResults', maxResults.toString());

    const res = await fetch(url, { headers: { Authorization: `Bearer ${googleToken}` } });
    if (!res.ok) throw new Error(`Gmail API error: ${res.status}`);
    const data = await res.json();
    
    if (!data.messages) return [];

    const emailPromises = data.messages.map(async (msg) => {
      try {
        const msgRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=List-Unsubscribe`, {
          headers: { Authorization: `Bearer ${googleToken}` }
        });
        if (!msgRes.ok) return null;

        const msgData = await msgRes.json();
        const headers = msgData.payload?.headers || [];
        const getHeader = (name) => {
          const found = headers.find(h => h.name.toLowerCase() === name.toLowerCase());
          return found ? found.value : "";
        };

        return {
          id: msgData.id,
          from: getHeader("from"),
          subject: getHeader("subject"),
          date: getHeader("date"),
          snippet: (msgData.snippet || "").slice(0, 160),
          unsubscribe: extractUnsubscribeUrl(getHeader("list-unsubscribe")),
        };
      } catch (err) {
        return null;
      }
    });

    const results = await Promise.all(emailPromises);
    return results.filter(Boolean);
  }

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, chatLoading]);

  async function runAction(action, forceRefresh = false) {
    if (Date.now() < cooldownUntil) return;
    setError(null);
    setLoadedAction(action.id);

    if (!forceRefresh) {
      const cached = getCachedResult(action.id);
      if (cached) {
        setEmails(cached.emails);
        setCacheInfo({ actionId: action.id, timestamp: cached.timestamp });
        return;
      }
    }

    setLoading(true);
    setEmails([]);
    setCacheInfo(null);
    try {
      if (!googleToken) {
        throw new Error("Please connect to Google first.");
      }

      const rawEmails = await fetchRealEmails(action.query, action.maxResults);
      if (rawEmails.length === 0) {
        setEmails([]);
        return;
      }

      // Unsubscribe links come straight from Gmail headers, not the model —
      // no need to spend tokens sending them to Groq, just merge back after.
      const unsubscribeById = Object.fromEntries(rawEmails.map(e => [e.id, e.unsubscribe]));
      const emailsForModel = rawEmails.map(({ unsubscribe, ...rest }) => rest);
      const userContent = `${action.prompt}\n\nRAW EMAILS JSON:\n${JSON.stringify(emailsForModel)}`;

      const completion = await callGroq(
        [
          {
            role: "system",
            content: `You are an email assistant that analyzes arrays of email data. \nIMPORTANT: Always respond with ONLY a valid JSON array matching the prompt schema. No markdown, no backticks, no explanation. Just the raw JSON array.\nIf you encounter an error, return: []`,
          },
          { role: "user", content: userContent },
        ],
        1500,
      );
      const allText = completion.choices[0]?.message?.content || "";
      const parsed = parseEmailArray(allText).map(e => ({
        ...e,
        unsubscribe: unsubscribeById[e.id] || null,
      }));
      setEmails(parsed);
      if (parsed.length > 0) {
        setCachedResult(action.id, parsed);
        setCacheInfo({ actionId: action.id, timestamp: Date.now() });
      }
    } catch (e) {
      if (isRateLimitError(e)) {
        const waitMs = parseRetryAfterMs(e.message) ?? 30000;
        setCooldownUntil(Date.now() + waitMs);
        setError(`Rate limit reached on the free Groq tier — please wait ${Math.ceil(waitMs / 1000)}s before trying another action.`);
      } else {
        setError(`Error: ${e.message || "Could not load emails."}`);
      }
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  async function sendChat() {
    const text = chatInput.trim();
    if (!text || chatLoading || Date.now() < cooldownUntil) return;
    setChatInput("");
    const userMsg = { role: "user", text };
    setChatMessages(prev => [...prev, userMsg]);
    setChatLoading(true);
    try {
      const history = chatMessages
        .filter(m => m.role !== "assistant" || m !== chatMessages[0])
        .slice(-6)
        .map(m => ({ role: m.role === "user" ? "user" : "assistant", content: m.text }));

      let chatContext = text;
      if (googleToken) {
        // optionally fetch 5 latest emails for context behind the scenes
        try {
          const recentEmails = await fetchRealEmails("in:inbox", 5);
          const recentForModel = recentEmails.map(({ unsubscribe, ...rest }) => rest);
          chatContext = `Context (Latest 5 Emails):\n${JSON.stringify(recentForModel)}\n\nUser Message:\n${text}`;
        } catch (err) {
          // ignore error, just send standard text
        }
      }

      const completion = await callGroq(
        [
          { role: "system", content: CHAT_SYSTEM },
          ...history,
          { role: "user", content: chatContext },
        ],
        1024,
      );
      const reply = completion.choices[0]?.message?.content || "";
      
      setChatMessages(prev => [...prev, { role: "assistant", text: reply }]);
    } catch (e) {
      if (isRateLimitError(e)) {
        const waitMs = parseRetryAfterMs(e.message) ?? 30000;
        setCooldownUntil(Date.now() + waitMs);
        setChatMessages(prev => [...prev, { role: "assistant", text: `Rate limit reached on the free Groq tier — please wait ${Math.ceil(waitMs / 1000)}s and try again.` }]);
      } else {
        setChatMessages(prev => [...prev, { role: "assistant", text: `Sorry, something went wrong: ${e.message || "please try again."}` }]);
      }
    } finally {
      setChatLoading(false);
    }
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=DM+Mono:wght@300;400;500&display=swap');

        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        body {
          background: #0a0a0f;
          color: #e8e4dc;
          font-family: 'DM Mono', monospace;
          min-height: 100vh;
        }

        .app {
          max-width: 780px;
          margin: 0 auto;
          padding: 32px 20px 60px;
        }

        .header {
          margin-bottom: 40px;
        }

        .header-eyebrow {
          font-family: 'DM Mono', monospace;
          font-size: 10px;
          letter-spacing: 0.3em;
          color: #5a9a7a;
          text-transform: uppercase;
          margin-bottom: 8px;
        }

        .header-title {
          font-family: 'Syne', sans-serif;
          font-size: clamp(28px, 6vw, 48px);
          font-weight: 800;
          line-height: 1;
          color: #f0ece3;
          letter-spacing: -0.02em;
        }

        .header-title span {
          color: #5a9a7a;
        }

        .header-sub {
          font-size: 12px;
          color: #5a5a6a;
          margin-top: 8px;
          letter-spacing: 0.05em;
        }

        .tabs {
          display: flex;
          gap: 2px;
          background: #12121a;
          border-radius: 10px;
          padding: 4px;
          margin-bottom: 28px;
          border: 1px solid #1e1e2a;
        }

        .tab {
          flex: 1;
          padding: 10px;
          border-radius: 7px;
          border: none;
          background: transparent;
          color: #5a5a6a;
          font-family: 'DM Mono', monospace;
          font-size: 11px;
          letter-spacing: 0.1em;
          cursor: pointer;
          transition: all 0.2s;
          text-transform: uppercase;
        }

        .tab.active {
          background: #1e1e2a;
          color: #5a9a7a;
        }

        /* INBOX TAB */
        .action-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
          margin-bottom: 28px;
        }

        .action-btn {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 14px 16px;
          background: #12121a;
          border: 1px solid #1e1e2a;
          border-radius: 10px;
          color: #9a9aaa;
          font-family: 'DM Mono', monospace;
          font-size: 11px;
          letter-spacing: 0.08em;
          cursor: pointer;
          transition: all 0.2s;
          text-align: left;
        }

        .action-btn:hover, .action-btn.active {
          border-color: #5a9a7a;
          color: #5a9a7a;
          background: #0f1a15;
        }

        .action-icon {
          font-size: 16px;
          width: 24px;
          text-align: center;
        }

        .results-area {
          min-height: 200px;
        }

        .status-msg {
          text-align: center;
          padding: 48px 20px;
          color: #3a3a4a;
          font-size: 12px;
          letter-spacing: 0.1em;
        }

        .status-msg .icon {
          font-size: 32px;
          display: block;
          margin-bottom: 12px;
          opacity: 0.4;
        }

        .loading-bar {
          height: 2px;
          background: linear-gradient(90deg, transparent, #5a9a7a, transparent);
          border-radius: 2px;
          margin-bottom: 24px;
          animation: shimmer 1.2s infinite;
          background-size: 200% 100%;
        }

        @keyframes shimmer {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }

        .email-card {
          background: #12121a;
          border: 1px solid #1e1e2a;
          border-radius: 10px;
          padding: 16px;
          margin-bottom: 10px;
          transition: all 0.2s;
          animation: slideIn 0.3s ease both;
        }

        @keyframes slideIn {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .email-card:hover {
          border-color: #2e2e3e;
          background: #14141e;
        }

        .card-header {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 10px;
        }

        .sender-avatar {
          width: 34px;
          height: 34px;
          border-radius: 8px;
          background: #1e2e28;
          color: #5a9a7a;
          font-family: 'Syne', sans-serif;
          font-weight: 700;
          font-size: 14px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .card-meta {
          flex: 1;
          min-width: 0;
        }

        .card-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
        }

        .from {
          font-size: 12px;
          color: #c8c4bc;
          font-weight: 500;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .date {
          font-size: 10px;
          color: #3a3a4a;
          flex-shrink: 0;
        }

        .subject {
          font-size: 11px;
          color: #6a6a7a;
          margin-top: 2px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .summary {
          font-size: 12px;
          color: #7a7a8a;
          line-height: 1.5;
          padding-top: 4px;
          border-top: 1px solid #1a1a24;
        }

        .badge {
          font-size: 9px;
          padding: 3px 7px;
          border-radius: 4px;
          letter-spacing: 0.1em;
          flex-shrink: 0;
        }

        .badge.high { background: #2a1a1a; color: #c07070; }
        .badge.action { background: #1a1e2a; color: #7090c0; }
        .badge.newsletter { background: #241a2a; color: #b090e0; }

        .action-pill {
          margin-top: 10px;
          padding: 8px 12px;
          background: #0f1520;
          border: 1px solid #1e2a40;
          border-radius: 6px;
          font-size: 11px;
          color: #7090c0;
        }

        .unsub-link {
          display: inline-block;
          margin-top: 10px;
          font-size: 11px;
          color: #b090e0;
          text-decoration: none;
          border-bottom: 1px dotted #b090e0;
        }

        .unsub-link:hover { color: #d0b0ff; }

        .cache-note {
          font-size: 10px;
          color: #3a3a4a;
          text-transform: none;
          letter-spacing: 0;
        }

        .refresh-link {
          background: none;
          border: none;
          color: #5a9a7a;
          font-family: 'DM Mono', monospace;
          font-size: 10px;
          cursor: pointer;
          padding: 0;
          text-decoration: underline;
        }

        .refresh-link:disabled { color: #3a3a4a; cursor: not-allowed; }

        .error-msg {
          padding: 16px;
          background: #1a0f0f;
          border: 1px solid #3a1a1a;
          border-radius: 8px;
          color: #c07070;
          font-size: 12px;
        }

        /* CHAT TAB */
        .chat-container {
          display: flex;
          flex-direction: column;
          height: 520px;
          background: #12121a;
          border: 1px solid #1e1e2a;
          border-radius: 12px;
          overflow: hidden;
        }

        .chat-messages {
          flex: 1;
          overflow-y: auto;
          padding: 20px;
          display: flex;
          flex-direction: column;
          gap: 14px;
          scrollbar-width: thin;
          scrollbar-color: #2a2a3a transparent;
        }

        .msg {
          max-width: 85%;
          animation: slideIn 0.2s ease;
        }

        .msg.user {
          align-self: flex-end;
        }

        .msg.assistant {
          align-self: flex-start;
        }

        .msg-bubble {
          padding: 12px 14px;
          border-radius: 10px;
          font-size: 12px;
          line-height: 1.6;
          white-space: pre-wrap;
        }

        .msg.user .msg-bubble {
          background: #1e2e28;
          color: #c8e4d8;
          border-bottom-right-radius: 3px;
        }

        .msg.assistant .msg-bubble {
          background: #1a1a26;
          color: #c8c4bc;
          border-bottom-left-radius: 3px;
          border: 1px solid #24243a;
        }

        .msg-label {
          font-size: 9px;
          letter-spacing: 0.15em;
          text-transform: uppercase;
          color: #3a3a4a;
          margin-bottom: 4px;
          padding: 0 2px;
        }

        .msg.user .msg-label { text-align: right; }

        .typing-dots {
          display: flex;
          gap: 5px;
          padding: 14px;
          align-items: center;
        }

        .typing-dots span {
          width: 6px;
          height: 6px;
          background: #5a9a7a;
          border-radius: 50%;
          animation: bounce 1.2s infinite;
        }

        .typing-dots span:nth-child(2) { animation-delay: 0.2s; }
        .typing-dots span:nth-child(3) { animation-delay: 0.4s; }

        @keyframes bounce {
          0%, 80%, 100% { transform: translateY(0); opacity: 0.3; }
          40% { transform: translateY(-5px); opacity: 1; }
        }

        .chat-input-area {
          display: flex;
          gap: 8px;
          padding: 12px;
          border-top: 1px solid #1e1e2a;
          background: #0e0e16;
        }

        .chat-input {
          flex: 1;
          background: #18181f;
          border: 1px solid #2a2a3a;
          border-radius: 8px;
          padding: 10px 14px;
          color: #e8e4dc;
          font-family: 'DM Mono', monospace;
          font-size: 12px;
          outline: none;
          transition: border-color 0.2s;
          resize: none;
          height: 42px;
        }

        .chat-input:focus {
          border-color: #5a9a7a;
        }

        .chat-input::placeholder { color: #3a3a4a; }

        .send-btn {
          width: 42px;
          height: 42px;
          border-radius: 8px;
          background: #5a9a7a;
          border: none;
          color: #0a0a0f;
          font-size: 16px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.2s;
          flex-shrink: 0;
        }

        .send-btn:hover { background: #6aaa8a; }
        .send-btn:disabled { background: #2a2a3a; color: #4a4a5a; cursor: not-allowed; }

        .email-count {
          font-size: 10px;
          color: #3a5a4a;
          letter-spacing: 0.15em;
          margin-bottom: 14px;
          text-transform: uppercase;
        }

        .google-btn {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 8px 16px;
          background: #e8e4dc;
          color: #0a0a0f;
          border: none;
          border-radius: 8px;
          font-family: 'DM Mono', monospace;
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s;
          margin-bottom: 24px;
        }

        .google-btn:hover { background: #fff; }
      `}</style>

      <div className="app">
        <div className="header">
          <div className="header-eyebrow">▸ connected to gmail</div>
          <h1 className="header-title">Mail<br /><span>Mind</span></h1>
          <p className="header-sub">intelligent inbox companion</p>
        </div>

        <div className="tabs">
          <button className={`tab ${activeTab === "inbox" ? "active" : ""}`} onClick={() => setActiveTab("inbox")}>
            ◈ Inbox
          </button>
          <button className={`tab ${activeTab === "chat" ? "active" : ""}`} onClick={() => setActiveTab("chat")}>
            ◉ Chat
          </button>
        </div>

        {!googleToken ? (
          <div className="status-msg" style={{ padding: "80px 20px" }}>
            <span className="icon">✉</span>
            Connect your Gmail account to manage your inbox.
            <br/><br/>
            <button className="google-btn" onClick={handleGoogleLogin}>
              Connect Google Account
            </button>
          </div>
        ) : (
          <>
            {activeTab === "inbox" && (
          <>
            <div className="action-grid">
              {ACTIONS.map(action => (
                <button
                  key={action.id}
                  className={`action-btn ${loadedAction === action.id ? "active" : ""}`}
                  onClick={() => runAction(action)}
                  disabled={loading || cooldownSecs > 0}
                >
                  <span className="action-icon">{action.icon}</span>
                  {action.label}
                </button>
              ))}
            </div>

            <div className="results-area">
              {loading && <div className="loading-bar" />}
              {cooldownSecs > 0 && !loading && (
                <div className="status-msg">⏳ Rate limit cooling down — {cooldownSecs}s left</div>
              )}
              {error && <div className="error-msg">⚠ {error}</div>}
              {!loading && !error && emails.length === 0 && (
                <div className="status-msg">
                  <span className="icon">◈</span>
                  Select an action above to fetch your emails
                </div>
              )}
              {!loading && emails.length > 0 && (
                <>
                  <div className="email-count">
                    ↳ {emails.length} emails found
                    {cacheInfo?.actionId === loadedAction && (
                      <span className="cache-note">
                        {" "}· cached {formatRelativeTime(cacheInfo.timestamp)}
                        {" "}
                        <button
                          className="refresh-link"
                          onClick={() => runAction(ACTIONS.find(a => a.id === loadedAction), true)}
                          disabled={loading || cooldownSecs > 0}
                        >
                          Refresh
                        </button>
                      </span>
                    )}
                  </div>
                  {emails.map((email, i) => (
                    <EmailCard key={email.id || i} email={email} index={i} />
                  ))}
                </>
              )}
            </div>
          </>
        )}

        {activeTab === "chat" && (
          <div className="chat-container">
            <div className="chat-messages">
              {chatMessages.map((msg, i) => (
                <div key={i} className={`msg ${msg.role}`}>
                  <div className="msg-label">{msg.role === "user" ? "you" : "ai agent"}</div>
                  <div className="msg-bubble">{msg.text}</div>
                </div>
              ))}
              {chatLoading && (
                <div className="msg assistant">
                  <div className="msg-label">ai agent</div>
                  <div className="msg-bubble" style={{ padding: "6px 10px" }}>
                    <TypingDots />
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
            <div className="chat-input-area">
              <input
                className="chat-input"
                placeholder={cooldownSecs > 0 ? `Rate limited — wait ${cooldownSecs}s...` : "Ask about your emails..."}
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                onKeyDown={e => e.key === "Enter" && !e.shiftKey && sendChat()}
                disabled={chatLoading || cooldownSecs > 0}
              />
              <button className="send-btn" onClick={sendChat} disabled={chatLoading || cooldownSecs > 0 || !chatInput.trim()}>
                ↑
              </button>
            </div>
          </div>
        )}
          </>
        )}
      </div>
    </>
  );
}
