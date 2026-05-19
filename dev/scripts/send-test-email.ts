import "dotenv/config";
import { AgentMailClient } from "agentmail";

async function main() {
  const apiKey = process.env.AGENTMAIL_API_KEY;
  const inboxId = process.env.AGENTMAIL_INBOX_ID;
  if (!apiKey) throw new Error("AGENTMAIL_API_KEY missing");
  if (!inboxId) throw new Error("AGENTMAIL_INBOX_ID missing");

  const to = process.argv[2];
  if (!to) {
    console.error("Usage: npm run send-test -- <recipient@example.com>");
    process.exit(1);
  }

  const client = new AgentMailClient({ apiKey });
  const result = await client.inboxes.messages.send(inboxId, {
    to: [to],
    subject: "AgentMail test",
    text: "Hello from the agentmail_test dev script.",
  });
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
