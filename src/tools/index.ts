import { createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import {
  sendEmailTool,
  listMessagesTool,
  getMessageTool,
  replyMessageTool,
} from "./email.js";
import { nowTool, echoTool } from "./utility.js";

export const TOOL_SERVER_NAME = "project-tools";

export const toolServer = createSdkMcpServer({
  name: TOOL_SERVER_NAME,
  version: "0.1.0",
  tools: [
    sendEmailTool,
    listMessagesTool,
    getMessageTool,
    replyMessageTool,
    nowTool,
    echoTool,
  ],
});

const TOOL_NAMES = [
  "send_email",
  "list_messages",
  "get_message",
  "reply_to_message",
  "current_time",
  "echo",
];

export const ALLOWED_TOOL_IDS = TOOL_NAMES.map(
  (name) => `mcp__${TOOL_SERVER_NAME}__${name}`,
);

export const EMAIL_TOOL_IDS = [
  "send_email",
  "list_messages",
  "get_message",
  "reply_to_message",
].map((name) => `mcp__${TOOL_SERVER_NAME}__${name}`);
