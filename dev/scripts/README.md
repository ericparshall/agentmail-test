# dev/scripts

One-off operational scripts. Run via the npm wrappers in the project root.

| Script | npm command | Purpose |
| --- | --- | --- |
| `ngrok.sh` | `npm run ngrok` | Expose `http://localhost:$PORT` via ngrok. |
| `create-inbox.ts` | `npm run create-inbox` | Create a fresh AgentMail inbox. Copy the ID into `.env`. |
| `register-webhook.ts` | `npm run register-webhook -- <https-url>` | Register a webhook subscription pointing at `<url>/webhooks/agentmail`. |
| `list-webhooks.ts` | `npm run list-webhooks` | List existing webhook subscriptions. |
| `delete-webhook.ts` | `npm run delete-webhook -- <webhook_id>` | Delete a webhook subscription. |
| `send-test-email.ts` | `npm run send-test -- <recipient>` | Send a test message from the configured inbox. |
| `post-test-webhook.ts` | `npm run post-test-webhook` | POST a fake `message.received` payload at the local webhook (no ngrok needed). |

Add new scripts here and wire them up in `package.json`.
