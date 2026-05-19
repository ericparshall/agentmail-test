import {
  query,
  type Options,
  type SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";
import {
  toolServer,
  TOOL_SERVER_NAME,
  ALLOWED_TOOL_IDS,
  EMAIL_TOOL_IDS,
} from "./tools/index.js";

const MAIN_SYSTEM_PROMPT = `You are a helpful assistant in a chat application. You have access to custom project tools and can delegate to specialized subagents.

When the user asks anything about email — sending, reading, replying, listing inbox messages — delegate to the "email-agent" subagent via the Agent tool. Do not call email tools directly from the main loop; let the specialist handle them.

The user prompt may contain prior conversation history with markers like [USER @ ts], [ASSISTANT @ ts], [EVENT:source @ ts], [SYSTEM @ ts]. Treat those as context. Respond only to the most recent USER message, taking the prior context into account. EVENT entries (e.g. inbound emails received via webhook) are real-world signals you should react to when relevant.

For other tasks, use the available tools or respond directly. Be concise.`;

const EMAIL_AGENT_PROMPT = `You are an email specialist. You manage an AgentMail inbox.

Capabilities:
- send_email: compose and send new messages
- list_messages: list recent inbox messages
- get_message: read a specific message by ID
- reply_to_message: reply to an existing message

When asked to send an email, confirm you have: recipient(s), subject, and body. If anything is missing, ask the parent agent only via your final response (return a clear question). When sending, prefer plain text unless HTML is explicitly requested.

After completing the task, return a short summary of what you did.`;

export type AgentEvent =
  | { type: "system"; subtype?: string; data: any }
  | { type: "assistant_text"; text: string; subagent: boolean }
  | { type: "tool_use"; name: string; input: any; subagent: boolean }
  | { type: "tool_result"; output: string; subagent: boolean }
  | { type: "subagent_started"; name: string }
  | { type: "result"; result: string; cost?: number }
  | { type: "error"; error: string };

export function buildOptions(): Options {
  return {
    systemPrompt: MAIN_SYSTEM_PROMPT,
    allowedTools: ["Agent", ...ALLOWED_TOOL_IDS],
    mcpServers: {
      [TOOL_SERVER_NAME]: {
        type: "sdk",
        name: TOOL_SERVER_NAME,
        instance: toolServer.instance,
      },
    },
    agents: {
      "email-agent": {
        description:
          "Email specialist. Use whenever the user wants to send, read, list, or reply to email.",
        prompt: EMAIL_AGENT_PROMPT,
        tools: EMAIL_TOOL_IDS,
        model: "inherit",
      },
    },
    permissionMode: "bypassPermissions",
    maxTurns: 20,
  };
}

export async function* runAgent(
  prompt: string,
): AsyncGenerator<AgentEvent> {
  const options = buildOptions();
  try {
    for await (const message of query({ prompt, options })) {
      yield* normalizeMessage(message);
    }
  } catch (err) {
    yield { type: "error", error: err instanceof Error ? err.message : String(err) };
  }
}

function* normalizeMessage(message: SDKMessage): Generator<AgentEvent> {
  const m: any = message;
  const isSubagent = Boolean(m.parent_tool_use_id);

  if (m.type === "system") {
    yield { type: "system", subtype: m.subtype, data: m };
    return;
  }

  if (m.type === "assistant") {
    const blocks: any[] = m.message?.content ?? [];
    for (const block of blocks) {
      if (block.type === "text" && block.text) {
        yield { type: "assistant_text", text: block.text, subagent: isSubagent };
      } else if (block.type === "tool_use") {
        if (block.name === "Agent" || block.name === "Task") {
          yield {
            type: "subagent_started",
            name: block.input?.subagent_type ?? "unknown",
          };
        } else {
          yield {
            type: "tool_use",
            name: block.name,
            input: block.input,
            subagent: isSubagent,
          };
        }
      }
    }
    return;
  }

  if (m.type === "user") {
    const blocks: any[] = m.message?.content ?? [];
    for (const block of blocks) {
      if (block.type === "tool_result") {
        const out = Array.isArray(block.content)
          ? block.content.map((c: any) => c.text ?? "").join("")
          : String(block.content ?? "");
        yield { type: "tool_result", output: out, subagent: isSubagent };
      }
    }
    return;
  }

  if (m.type === "result") {
    yield {
      type: "result",
      result: m.result ?? "",
      cost: m.total_cost_usd,
    };
  }
}
