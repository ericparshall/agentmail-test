import "dotenv/config";
import { AgentMailClient } from "agentmail";

async function main() {
  const apiKey = process.env.AGENTMAIL_API_KEY;
  if (!apiKey) throw new Error("AGENTMAIL_API_KEY missing");

  const id = process.argv[2];
  if (!id) {
    console.error("Usage: npm run delete-webhook -- <webhook_id>");
    process.exit(1);
  }

  const client = new AgentMailClient({ apiKey });
  await client.webhooks.delete(id);
  console.log(`Deleted webhook ${id}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
