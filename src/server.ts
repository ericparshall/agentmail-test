import "dotenv/config";
import express, { type Request, type Response } from "express";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { runAgent } from "./agent.js";
import { ConversationStore, type StreamEvent } from "./conversation.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: "5mb" }));

const PORT = Number(process.env.PORT ?? 3000);

const publicDir = path.join(__dirname, "..", "public");
app.use(express.static(publicDir));

const dataDir = path.join(__dirname, "..", "data");
const conversation = new ConversationStore(path.join(dataDir, "conversation.jsonl"));

// SSE clients listening to /stream
const sseClients = new Set<Response>();
conversation.on("event", (event: StreamEvent) => {
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of sseClients) {
    res.write(payload);
  }
});
conversation.on("reset", () => {
  for (const res of sseClients) {
    res.write(`event: reset\ndata: {}\n\n`);
  }
});

// Webhook log (still kept for /webhooks/events convenience)
type WebhookRecord = { received_at: string; event_type: string; payload: any };
const webhookEvents: WebhookRecord[] = [];

const INBOUND_EVENT_TYPES = new Set([
  "message.received",
  "message.received.spam",
  "message.received.blocked",
  "message.received.unauthenticated",
]);

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function fetchFullBody(messageId: string): Promise<string | null> {
  try {
    const { getAgentMail, getInboxId } = await import("./agentmail.js");
    const client = getAgentMail();
    const inboxId = getInboxId();
    const m: any = await client.inboxes.messages.get(inboxId, messageId);
    if (m?.text) return String(m.text);
    if (m?.html) return stripHtml(String(m.html));
    return null;
  } catch (err) {
    console.warn(`Could not fetch full body for ${messageId}:`, err);
    return null;
  }
}

function fmtRecipients(value: any): string {
  if (!value) return "";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

async function handleWebhook(req: Request, res: Response) {
  const payload = req.body ?? {};
  const eventType = payload.event_type ?? payload.eventType ?? "unknown";
  const record: WebhookRecord = {
    received_at: new Date().toISOString(),
    event_type: eventType,
    payload,
  };
  webhookEvents.unshift(record);
  if (webhookEvents.length > 100) webhookEvents.length = 100;

  const msg = payload?.message ?? {};
  const from = msg.from_ ?? msg.from ?? "unknown";
  const subject = msg.subject ?? "(no subject)";
  console.log(`[webhook ${req.path}] ${eventType} from=${from} subject=${subject}`);

  // Respond fast, do the rest async.
  res.status(200).json({ ok: true });

  if (!INBOUND_EVENT_TYPES.has(eventType)) return;

  const messageId = msg.message_id ?? msg.messageId ?? null;
  const threadId = msg.thread_id ?? msg.threadId ?? null;
  const to = fmtRecipients(msg.to);
  const cc = fmtRecipients(msg.cc);
  const sentAt = msg.timestamp ?? msg.received_at ?? msg.receivedAt ?? null;
  const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];

  let body: string = msg.text ?? "";
  if (!body && msg.html) body = stripHtml(String(msg.html));

  // Payloads >1MB drop text/html. Fall back to API.
  if (!body && messageId) {
    const fetched = await fetchFullBody(messageId);
    if (fetched) body = fetched;
  }

  const headerLines = [
    `Inbound email received via webhook (${eventType})`,
    `From: ${from}`,
    to ? `To: ${to}` : null,
    cc ? `Cc: ${cc}` : null,
    `Subject: ${subject}`,
    messageId ? `Message-ID: ${messageId}` : null,
    threadId ? `Thread-ID: ${threadId}` : null,
    sentAt ? `Received: ${sentAt}` : null,
    attachments.length
      ? `Attachments: ${attachments.map((a: any) => a.filename ?? a.name ?? "?").join(", ")}`
      : null,
  ].filter(Boolean);

  const content =
    headerLines.join("\n") +
    (body ? `\n\n--- BODY ---\n${body.slice(0, 8000)}${body.length > 8000 ? "\n…[truncated]" : ""}` : "\n\n(no body available)");

  try {
    await conversation.append({
      role: "event",
      source: `agentmail:${eventType}`,
      content,
      meta: {
        event_type: eventType,
        message_id: messageId,
        thread_id: threadId,
        from,
        to: msg.to,
        cc: msg.cc,
        subject,
        timestamp: sentAt,
        has_attachments: attachments.length > 0,
      },
    });
  } catch (err) {
    console.error("Failed to append webhook to conversation:", err);
    return;
  }

  // Auto-reply: run agent with snarky-reply directive. Only for primary received events.
  if (eventType === "message.received" && messageId) {
    const history = conversation.formatHistory();
    const directive =
      `An inbound email just arrived (Message-ID: ${messageId}, From: ${from}, Subject: "${subject}").\n` +
      `Compose a SHORT, SNARKY but not mean reply that riffs on the actual content of the sender's message. ` +
      `Keep it 1-3 sentences, conversational, dry wit. No greetings like "Hi Alice" — open with the snark. ` +
      `Then delegate to the email-agent subagent to send the reply via reply_to_message with message_id="${messageId}". ` +
      `After the reply is sent, briefly summarize what you sent (one sentence).`;
    const agentPrompt =
      `Conversation history:\n\n${history}\n\n---\n${directive}`;
    runAgentTurn(agentPrompt, "agent:auto-reply");
  }
}

app.post("/webhooks/agentmail", handleWebhook);
app.post("/", handleWebhook);

app.get("/webhooks/events", (_req: Request, res: Response) => {
  res.json({ events: webhookEvents });
});

app.get("/conversation", (_req: Request, res: Response) => {
  res.json({ entries: conversation.getAll() });
});

app.post("/conversation/reset", async (_req: Request, res: Response) => {
  await conversation.reset();
  res.json({ ok: true });
});

app.post("/conversation/append", async (req: Request, res: Response) => {
  const { role, content, source, meta } = req.body ?? {};
  if (!role || !content) {
    res.status(400).json({ error: "role and content required" });
    return;
  }
  if (!["user", "assistant", "system", "event"].includes(role)) {
    res.status(400).json({ error: "invalid role" });
    return;
  }
  const entry = await conversation.append({ role, content, source, meta });
  res.json({ entry });
});

app.get("/stream", (_req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  res.write(`: connected\n\n`);

  sseClients.add(res);
  const heartbeat = setInterval(() => {
    res.write(`: ping\n\n`);
  }, 15000);

  _req.on("close", () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

function runAgentTurn(agentPrompt: string, source = "agent"): string {
  const streamId = randomUUID();
  conversation.broadcast({ type: "stream_start", stream_id: streamId, role: "assistant" });

  (async () => {
    let mainText = "";
    try {
      for await (const event of runAgent(agentPrompt)) {
        switch (event.type) {
          case "assistant_text": {
            if (!event.subagent) mainText += event.text;
            conversation.broadcast({
              type: "delta",
              stream_id: streamId,
              role: "assistant",
              text: event.text,
              subagent: event.subagent,
            });
            break;
          }
          case "subagent_started":
            conversation.broadcast({
              type: "subagent_started",
              stream_id: streamId,
              name: event.name,
            });
            break;
          case "tool_use":
            conversation.broadcast({
              type: "tool_use",
              stream_id: streamId,
              name: event.name,
              input: event.input,
              subagent: event.subagent,
            });
            break;
          case "tool_result":
            conversation.broadcast({
              type: "tool_result",
              stream_id: streamId,
              output: event.output,
              subagent: event.subagent,
            });
            break;
          case "error":
            conversation.broadcast({
              type: "agent_error",
              stream_id: streamId,
              error: event.error,
            });
            break;
          case "result":
          case "system":
            break;
        }
      }

      const finalText = mainText.trim();
      if (finalText) {
        await conversation.append({
          role: "assistant",
          content: finalText,
          source,
          meta: { stream_id: streamId },
        });
      }
    } catch (err) {
      conversation.broadcast({
        type: "agent_error",
        stream_id: streamId,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      conversation.broadcast({ type: "stream_end", stream_id: streamId });
    }
  })().catch((err) => console.error("Agent run failed:", err));

  return streamId;
}

app.post("/chat", async (req: Request, res: Response) => {
  const prompt = String(req.body?.prompt ?? "").trim();
  if (!prompt) {
    res.status(400).json({ error: "prompt required" });
    return;
  }

  await conversation.append({ role: "user", content: prompt, source: "ui" });

  const history = conversation.formatHistory();
  const agentPrompt =
    `Conversation history:\n\n${history}\n\n---\nRespond to the most recent USER message.`;

  const streamId = runAgentTurn(agentPrompt, "agent");
  res.status(202).json({ stream_id: streamId });
});

app.get("/health", (_req: Request, res: Response) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.listen(PORT, () => {
  console.log(`Server on http://localhost:${PORT}`);
  console.log(`  UI:           http://localhost:${PORT}/`);
  console.log(`  Webhook POST: http://localhost:${PORT}/  and  /webhooks/agentmail`);
  console.log(`  Stream SSE:   http://localhost:${PORT}/stream`);
  console.log(`  Conv file:    ${path.join(dataDir, "conversation.jsonl")}`);
});
