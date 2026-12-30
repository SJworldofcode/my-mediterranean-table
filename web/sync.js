// Sign-in with Google and two-way sync with the server. Local storage stays the working copy;
// the server holds the copy used by your other devices. Newest edit wins per value.
import { GOOGLE_CLIENT_ID } from "./sync-config.js";
import { SYNC_NAMES, localMeta, applyRemote, readStored, onLocalChange } from "./store.js";

const TOKEN_KEY = "med_table_id_token";
const PUSH_DELAY_MS = 2000;

let token = null;
let tokenExp = 0;
let pushTimer = null;
let box, label, onPulledCb;

function setStatus(text) { if (label) label.textContent = text; }

function parseToken(jwt) {
  try {
    const payload = JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.exp * 1000;
  } catch { return 0; }
}

function setToken(jwt) {
  token = jwt;
  tokenExp = parseToken(jwt);
  sessionStorage.setItem(TOKEN_KEY, jwt);
}

const signedIn = () => !!token && Date.now() < tokenExp - 60_000;

async function api(method, body) {
  const res = await fetch("/api/state", {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) throw Object.assign(new Error("signed out"), { auth: true });
  if (!res.ok) throw new Error(`sync failed: ${res.status}`);
  return method === "GET" ? res.json() : null;
}

async function pushOne(name) {
  const value = readStored(name);
  const meta = localMeta();
  await api("PUT", { key: name, value, updated_at: meta[name] || Date.now() });
}

// Pull values the server has newer; push values this device has newer.
export async function syncNow() {
  if (!signedIn()) return;
  setStatus("Syncing…");
  try {
    const rows = await api("GET");
    let pulled = false;
    for (const row of rows) {
      const local = localMeta()[row.key] || 0;
      if (row.updated_at > local) {
        applyRemote(row.key, row.value, row.updated_at);
        pulled = true;
      }
    }
    for (const name of SYNC_NAMES) {
      const remote = rows.find(r => r.key === name);
      const local = localMeta()[name] || 0;
      if (!remote || local > remote.updated_at) await pushOne(name);
    }
    setStatus(`Synced ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`);
    if (pulled && onPulledCb) onPulledCb();
  } catch (err) {
    if (err.auth) { token = null; sessionStorage.removeItem(TOKEN_KEY); setStatus("Sign in again"); }
    else setStatus("Sync failed — saved locally");
  }
}

// Debounced push after local edits.
function schedulePush() {
  if (!signedIn()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    try {
      const meta = localMeta();
      for (const name of SYNC_NAMES) if (meta[name]) await pushOne(name);
      setStatus(`Saved ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`);
    } catch {
      setStatus("Sync failed — saved locally");
    }
  }, PUSH_DELAY_MS);
}

function mountBox() {
  box = document.createElement("div");
  box.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:40;background:#fff;border:1px solid #C8A96E;border-radius:999px;padding:4px 10px;display:flex;align-items:center;gap:8px;font:12px Georgia,serif;color:#2C2416;box-shadow:0 2px 8px rgba(44,36,22,.15)";
  label = document.createElement("span");
  label.textContent = "Local only";
  const button = document.createElement("span");
  button.id = "g-signin";
  box.append(label, button);
  document.body.append(box);
  return button;
}

// Call once per page. onPulled runs after newer server data was written locally (page reloads to show it).
export function initSync({ onPulled } = {}) {
  onPulledCb = onPulled;
  const slot = mountBox();
  if (!GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID.startsWith("PASTE")) {
    setStatus("Local only (sync not set up)");
    return;
  }
  onLocalChange(schedulePush);

  const restored = sessionStorage.getItem(TOKEN_KEY);
  if (restored) { setToken(restored); if (signedIn()) syncNow(); }

  const start = () => {
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: (resp) => { setToken(resp.credential); syncNow(); },
    });
    window.google.accounts.id.renderButton(slot, { theme: "outline", size: "medium", text: "signin" });
  };
  if (window.google?.accounts?.id) start();
  else window.addEventListener("load", () => window.google?.accounts?.id ? start() : setStatus("Google sign-in unavailable"));
}
