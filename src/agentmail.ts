import { AgentMailClient } from "agentmail";

let client: AgentMailClient | null = null;

export function getAgentMail(): AgentMailClient {
  if (client) return client;
  const apiKey = process.env.AGENTMAIL_API_KEY;
  if (!apiKey) {
    throw new Error("AGENTMAIL_API_KEY missing in env");
  }
  client = new AgentMailClient({ apiKey });
  return client;
}

export function getInboxId(): string {
  const id = process.env.AGENTMAIL_INBOX_ID;
  if (!id) {
    throw new Error(
      "AGENTMAIL_INBOX_ID missing in env. Create one with `npm run create-inbox` or via AgentMail dashboard.",
    );
  }
  return id;
}
