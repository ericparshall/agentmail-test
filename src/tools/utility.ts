import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

export const nowTool = tool(
  "current_time",
  "Return the current ISO timestamp. Use when reasoning about scheduling or time-sensitive content.",
  {},
  async () => ({
    content: [{ type: "text", text: new Date().toISOString() }],
  }),
);

export const echoTool = tool(
  "echo",
  "Echo input. Useful as a sanity check that custom tools are wired.",
  { text: z.string() },
  async ({ text }) => ({ content: [{ type: "text", text }] }),
);
