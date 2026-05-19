import "dotenv/config";

// Simulate an inbound AgentMail webhook hitting the local server.
// Useful for testing without ngrok / a real inbox.

async function main() {
  const port = process.env.PORT ?? "3000";
  const url = `http://localhost:${port}/webhooks/agentmail`;

  const body = {
    event_type: "message.received",
    event_id: `evt_${Date.now()}`,
    message: {
      message_id: `msg_${Date.now()}`,
      from_: "test-sender@example.com",
      to: ["you@yourinbox.agentmail.to"],
      subject: "Hello from post-test-webhook",
      text: "This is a simulated inbound email payload.",
    },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  console.log(`${res.status} ${res.statusText}`);
  console.log(await res.text());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
