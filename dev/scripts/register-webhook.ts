import "dotenv/config";
import { AgentMailClient } from "agentmail";

const DEFAULT_EVENTS = [
  "message.received",
  "message.sent",
  "message.delivered",
  "message.bounced",
];

async function main() {
  const apiKey = process.env.AGENTMAIL_API_KEY;
  if (!apiKey) throw new Error("AGENTMAIL_API_KEY missing");

  const baseUrl = process.argv[2] ?? process.env.WEBHOOK_BASE_URL;
  if (!baseUrl) {
    console.error("Usage: npm run register-webhook -- <https-base-url>");
    console.error("Example: npm run register-webhook -- https://abc123.ngrok.app");
    process.exit(1);
  }

  const url = baseUrl.replace(/\/$/, "") + "/webhooks/agentmail";
  const inboxId = process.env.AGENTMAIL_INBOX_ID;

  const client = new AgentMailClient({ apiKey });
  const payload: any = { url, eventTypes: DEFAULT_EVENTS };
  if (inboxId) payload.inboxIds = [inboxId];

  const result = await client.webhooks.create(payload);
  console.log("Webhook registered:");
  console.log(JSON.stringify(result, null, 2));
  console.log("\nSAVE the webhook secret (if present) for signature verification.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
