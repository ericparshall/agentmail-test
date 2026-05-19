import "dotenv/config";
import { AgentMailClient } from "agentmail";

async function main() {
  const apiKey = process.env.AGENTMAIL_API_KEY;
  if (!apiKey) throw new Error("AGENTMAIL_API_KEY missing");

  const client = new AgentMailClient({ apiKey });
  const inbox = await client.inboxes.create({});

  console.log("Inbox created:");
  console.log(JSON.stringify(inbox, null, 2));
  const id = (inbox as any).inboxId ?? (inbox as any).inbox_id;
  console.log(`\nSet AGENTMAIL_INBOX_ID=${id} in .env`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
