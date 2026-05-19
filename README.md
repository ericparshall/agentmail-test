# agentmail_test

TypeScript chat app built on the **Anthropic Agent SDK** with:

- HTTP webhook endpoint for inbound AgentMail events
- ChatGPT/Claude-style web UI
- Main agent that delegates to specialized subagents
- Custom in-process tools (defined in `src/tools/`)
- AgentMail integration for sending/reading email

## Stack

- `@anthropic-ai/claude-agent-sdk` — agent runtime (only AI SDK used)
- `agentmail` — email send/receive
- `express` — HTTP server (webhook + chat SSE + static UI)
- `tsx` — TS execution
- `zod` — tool schemas

## Setup

```bash
npm install
cp .env.example .env
# fill in ANTHROPIC_API_KEY, AGENTMAIL_API_KEY
```

The Agent SDK uses the Claude Code CLI under the hood — install it if not present:

```bash
npm install -g @anthropic-ai/claude-code
```

Create an inbox (one-time) and copy the printed ID into `.env` as `AGENTMAIL_INBOX_ID`:

```bash
npm run create-inbox
```

## Run

```bash
npm run dev
```

- UI:                 http://localhost:3000/
- Webhook (AgentMail): `POST http://localhost:3000/webhooks/agentmail`
- Webhook log (JSON):  `GET http://localhost:3000/webhooks/events`
- Health:             `GET http://localhost:3000/health`

## Webhook: expose with ngrok

Install ngrok:

```bash
brew install ngrok                   # macOS
# or download: https://ngrok.com/download
ngrok config add-authtoken <TOKEN>   # one-time
```

Start the tunnel (in a second terminal, while `npm run dev` runs):

```bash
npm run ngrok           # defaults to port 3000
# or: npm run ngrok -- 4000
```

Copy the forwarding HTTPS URL ngrok prints, then register the webhook with AgentMail:

```bash
npm run register-webhook -- https://<your-subdomain>.ngrok.app
```

That subscribes `<url>/webhooks/agentmail` to `message.received`, `message.sent`,
`message.delivered`, `message.bounced` (scoped to `AGENTMAIL_INBOX_ID` if set).

Other webhook ops:

```bash
npm run list-webhooks
npm run delete-webhook -- <webhook_id>
```

Local-only smoke test (no ngrok / AgentMail needed):

```bash
npm run post-test-webhook
curl http://localhost:3000/webhooks/events
```

## Project layout

```
src/
  server.ts         # Express: /chat, /stream SSE, /conversation*, /webhooks/*
  agent.ts          # Main agent + email-agent subagent + event stream
  agentmail.ts      # AgentMail client singleton
  conversation.ts   # Persistent ConversationStore (JSONL + fs.watch + pub/sub)
  tools/
    index.ts        # MCP server registering tools
    email.ts        # send_email, list_messages, get_message, reply_to_message
    utility.ts      # current_time, echo
public/
  index.html        # Chat UI
  app.js            # Live client (history fetch + SSE subscribe)
  styles.css
data/
  conversation.jsonl  # Append-only persistent transcript (git-ignored)
dev/
  scripts/          # One-off operational scripts (see dev/scripts/README.md)
    ngrok.sh
    create-inbox.ts
    register-webhook.ts
    list-webhooks.ts
    delete-webhook.ts
    send-test-email.ts
    post-test-webhook.ts
```

## Define a new tool

Add to `src/tools/`:

```ts
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

export const myTool = tool(
  "my_tool",
  "Describe what it does so the agent knows when to call it",
  { foo: z.string() },
  async ({ foo }) => ({
    content: [{ type: "text", text: `did ${foo}` }],
  }),
);
```

Then register it in `src/tools/index.ts` (add to the `tools: [...]` array and
append the tool name to `TOOL_NAMES`).

## How delegation works

The main agent is told to delegate any email task to the `email-agent`
subagent. That subagent has a focused system prompt and is restricted to the
email tools only. Subagent invocation and streamed text are forwarded to the UI
so you can see who's doing what.

## Persistent conversation

The full chat history is appended to `data/conversation.jsonl` (gitignored).
Every chat turn flattens the entire file into the prompt sent to the agent, so
context is fully restored across server restarts and across processes.

Endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/conversation` | Returns all stored entries as JSON. |
| `POST` | `/conversation/append` | Append an entry from any process. Body: `{ role, content, source?, meta? }` where role ∈ `user \| assistant \| system \| event`. |
| `GET` | `/stream` | SSE stream of persisted entries + ephemeral agent activity (deltas, tool calls, subagent invocations). |
| `POST` | `/chat` | Append a user message and run the agent against full history. Returns `{ stream_id }`; live output flows through `/stream`. |

Inbound webhook hits (`POST /` and `POST /webhooks/agentmail`) also append an
`event` entry to the conversation, so the agent reacts to inbound email on its
next turn.

### External writes

Two ways to mutate the conversation from another process:

1. HTTP — preferred, keeps in-memory state, file, and connected UIs in sync:
   ```bash
   curl -X POST http://localhost:3000/conversation/append \
     -H 'Content-Type: application/json' \
     -d '{"role":"event","source":"cron","content":"Daily summary triggered"}'
   ```
2. File — append a JSON line directly to `data/conversation.jsonl`. The server
   watches the file via `fs.watch`, picks up new lines, and broadcasts them to
   any UI subscribed to `/stream`.

Both paths converge on the same broadcast channel, so any tab open at the UI
sees the addition immediately.
