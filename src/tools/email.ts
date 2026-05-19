import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { getAgentMail, getInboxId } from "../agentmail.js";

export const sendEmailTool = tool(
  "send_email",
  "Send an email from the configured AgentMail inbox. Use this when the user asks to email someone.",
  {
    to: z.union([z.string(), z.array(z.string())]).describe("Recipient email address or list of addresses"),
    subject: z.string().describe("Email subject line"),
    text: z.string().optional().describe("Plain text body"),
    html: z.string().optional().describe("HTML body (optional, used in place of text if provided)"),
    cc: z.array(z.string()).optional().describe("CC recipients"),
    bcc: z.array(z.string()).optional().describe("BCC recipients"),
  },
  async ({ to, subject, text, html, cc, bcc }) => {
    const client = getAgentMail();
    const inboxId = getInboxId();
    const toList = Array.isArray(to) ? to : [to];
    const result = await client.inboxes.messages.send(inboxId, {
      to: toList,
      subject,
      text,
      html,
      cc,
      bcc,
    });
    return {
      content: [
        {
          type: "text",
          text: `Email sent. message_id=${(result as any).messageId ?? (result as any).message_id ?? "unknown"} to=${toList.join(", ")}`,
        },
      ],
    };
  },
);

export const listMessagesTool = tool(
  "list_messages",
  "List recent messages in the configured AgentMail inbox.",
  {
    limit: z.number().int().positive().max(50).optional().describe("Max messages to return (default 10)"),
  },
  async ({ limit }) => {
    const client = getAgentMail();
    const inboxId = getInboxId();
    const res: any = await client.inboxes.messages.list(inboxId, { limit: limit ?? 10 });
    const items = res?.messages ?? res?.data ?? res?.items ?? res;
    return {
      content: [{ type: "text", text: JSON.stringify(items, null, 2) }],
    };
  },
);

export const getMessageTool = tool(
  "get_message",
  "Fetch a single message by ID from the AgentMail inbox.",
  {
    message_id: z.string().describe("Message ID to fetch"),
  },
  async ({ message_id }) => {
    const client = getAgentMail();
    const inboxId = getInboxId();
    const msg: any = await client.inboxes.messages.get(inboxId, message_id);
    return { content: [{ type: "text", text: JSON.stringify(msg, null, 2) }] };
  },
);

export const replyMessageTool = tool(
  "reply_to_message",
  "Reply to an existing message in the AgentMail inbox.",
  {
    message_id: z.string().describe("Message ID to reply to"),
    text: z.string().optional().describe("Plain text reply body"),
    html: z.string().optional().describe("HTML reply body"),
  },
  async ({ message_id, text, html }) => {
    const client = getAgentMail();
    const inboxId = getInboxId();
    const result: any = await client.inboxes.messages.reply(inboxId, message_id, { text, html });
    return {
      content: [
        { type: "text", text: `Reply sent. id=${result?.messageId ?? result?.message_id ?? "unknown"}` },
      ],
    };
  },
);
