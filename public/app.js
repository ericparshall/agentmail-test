const messagesEl = document.getElementById("messages");
const form = document.getElementById("composer");
const input = document.getElementById("input");
const sendBtn = document.getElementById("send");

// stream_id -> { mainEl, subEl }
const activeStreams = new Map();
const seenEntryIds = new Set();

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

function scrollBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function makeBubble(kind, label) {
  const wrap = el("div", `msg ${kind}`);
  if (label) wrap.appendChild(el("span", "label", label));
  const body = el("div", "body");
  wrap.appendChild(body);
  messagesEl.appendChild(wrap);
  scrollBottom();
  return body;
}

function renderEntry(entry) {
  if (seenEntryIds.has(entry.id)) return;
  seenEntryIds.add(entry.id);

  let kind, label;
  switch (entry.role) {
    case "user":
      kind = "user"; label = "you"; break;
    case "assistant":
      kind = "assistant"; label = "assistant"; break;
    case "event":
      kind = "event"; label = entry.source ?? "event"; break;
    case "system":
    default:
      kind = "system"; label = entry.source ?? "system"; break;
  }

  const body = makeBubble(kind, label);
  body.textContent = entry.content;

  if (entry.role === "event" || entry.role === "system") {
    const ts = el("div", "ts", new Date(entry.timestamp).toLocaleString());
    body.parentElement.appendChild(ts);
  }
}

function ensureStreamBubbles(streamId) {
  let st = activeStreams.get(streamId);
  if (!st) {
    st = { mainBody: null, subBody: null };
    activeStreams.set(streamId, st);
  }
  return st;
}

function addToolBlock(label, name, input) {
  const wrap = el("div", "msg tool");
  wrap.appendChild(el("span", "label", label));
  wrap.appendChild(el("div", "body", `→ ${name}`));
  const det = document.createElement("details");
  det.className = "tool-details";
  const summary = document.createElement("summary");
  summary.textContent = "input";
  det.appendChild(summary);
  const pre = document.createElement("pre");
  pre.textContent = JSON.stringify(input, null, 2);
  det.appendChild(pre);
  wrap.appendChild(det);
  messagesEl.appendChild(wrap);
  scrollBottom();
}

function appendToolResult(text) {
  const wrap = el("div", "msg tool");
  wrap.appendChild(el("span", "label", "tool result"));
  const det = document.createElement("details");
  det.className = "tool-details";
  const summary = document.createElement("summary");
  summary.textContent = text.length > 120 ? text.slice(0, 120) + "..." : text;
  det.appendChild(summary);
  const pre = document.createElement("pre");
  pre.textContent = text;
  det.appendChild(pre);
  wrap.appendChild(det);
  messagesEl.appendChild(wrap);
  scrollBottom();
}

function handleStreamEvent(event) {
  switch (event.type) {
    case "entry": {
      const sid = event.entry.meta?.stream_id;
      if (sid && activeStreams.has(sid)) {
        const st = activeStreams.get(sid);
        if (st.mainBody) {
          // Reuse streaming bubble; mark id as seen so renderEntry skips it.
          st.mainBody.parentElement.classList.remove("pending");
          st.mainBody.textContent = event.entry.content;
          seenEntryIds.add(event.entry.id);
          st.mainBody = null;
          break;
        }
      }
      renderEntry(event.entry);
      break;
    }
    case "stream_start":
      ensureStreamBubbles(event.stream_id);
      break;
    case "stream_end":
      activeStreams.delete(event.stream_id);
      break;
    case "delta": {
      const st = ensureStreamBubbles(event.stream_id);
      if (event.subagent) {
        if (!st.subBody) st.subBody = makeBubble("subagent", "email-agent");
        st.subBody.textContent += event.text;
      } else {
        if (!st.mainBody) st.mainBody = makeBubble("assistant pending", "assistant");
        st.mainBody.textContent += event.text;
      }
      scrollBottom();
      break;
    }
    case "subagent_started": {
      makeBubble("subagent", "delegate").textContent = `→ ${event.name}`;
      const st = ensureStreamBubbles(event.stream_id);
      st.mainBody = null;
      st.subBody = null;
      break;
    }
    case "tool_use": {
      addToolBlock(event.subagent ? "tool (subagent)" : "tool", event.name, event.input);
      const st = ensureStreamBubbles(event.stream_id);
      st.mainBody = null;
      st.subBody = null;
      break;
    }
    case "tool_result":
      appendToolResult(event.output);
      break;
    case "agent_error":
      makeBubble("error", "error").textContent = event.error;
      break;
  }
}

async function loadInitial() {
  const res = await fetch("/conversation");
  const { entries } = await res.json();
  for (const entry of entries) renderEntry(entry);
}

function connectStream() {
  const es = new EventSource("/stream");
  es.onmessage = (ev) => {
    try {
      handleStreamEvent(JSON.parse(ev.data));
    } catch (err) {
      console.warn("bad stream event", err, ev.data);
    }
  };
  es.addEventListener("reset", async () => {
    messagesEl.innerHTML = "";
    seenEntryIds.clear();
    activeStreams.clear();
    await loadInitial();
  });
  es.onerror = () => {
    // EventSource auto-reconnects; nothing to do.
  };
}

async function sendPrompt(prompt) {
  const res = await fetch("/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt }),
  });
  if (!res.ok) {
    const text = await res.text();
    makeBubble("error", "error").textContent = `HTTP ${res.status}: ${text}`;
  }
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const prompt = input.value.trim();
  if (!prompt) return;
  input.value = "";
  sendBtn.disabled = true;
  try {
    await sendPrompt(prompt);
  } catch (err) {
    makeBubble("error", "error").textContent = String(err);
  } finally {
    sendBtn.disabled = false;
    input.focus();
  }
});

input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    form.requestSubmit();
  }
});

document.getElementById("reset").addEventListener("click", async () => {
  if (!confirm("Reset conversation? This deletes all history.")) return;
  await fetch("/conversation/reset", { method: "POST" });
});

(async () => {
  await loadInitial();
  connectStream();
})();
