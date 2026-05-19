#!/usr/bin/env bash
# Expose the local dev server through ngrok so AgentMail can reach the webhook.
#
# Install ngrok:
#   macOS: brew install ngrok
#   Other: https://ngrok.com/download
# Auth (one-time): ngrok config add-authtoken <YOUR_AUTHTOKEN>
#
# Usage: dev/scripts/ngrok.sh [port]

set -euo pipefail

PORT="${1:-${PORT:-3000}}"

if ! command -v ngrok >/dev/null 2>&1; then
  echo "ngrok not found. Install:"
  echo "  brew install ngrok        # macOS"
  echo "  https://ngrok.com/download"
  exit 1
fi

echo "Starting ngrok tunnel to http://localhost:${PORT}"
echo "Webhook URL will be:  <ngrok-https-url>/webhooks/agentmail"
echo
exec ngrok http "${PORT}"
