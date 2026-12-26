#!/usr/bin/env bash
# Starts the demo cafe on GitHub Codespaces, Linux or Mac.
# Windows uses start-demo.cmd. It is safe to run again: it keeps .env and the data.
set -euo pipefail
cd "$(dirname "$0")/.."

stop_with_message() {
  echo
  echo "$1"
  exit 1
}

# In a new codespace, Docker needs a few seconds to start.
for _ in $(seq 30); do
  docker info > /dev/null 2>&1 && break
  sleep 2
done
docker info > /dev/null 2>&1 || stop_with_message "Docker is not running. Start it, then run this again."

random_text() { od -An -N "$1" -tx1 /dev/urandom | tr -d ' \n'; }
if [ ! -f .env ]; then
  sed -e "s/change-me-database-password/$(random_text 16)/" \
      -e "s/change-me-session-secret/$(random_text 32)/" \
      -e "s/change-me-sample-password/demo-pass-2026/" .env.example > .env
fi
port=$(sed -n 's/^APP_PORT=\([0-9]*\).*/\1/p' .env)

echo "Starting. The first time takes a few minutes."
docker compose up -d --build || stop_with_message "The app could not start. The reason is in the lines above."

# Wait up to 60 seconds until the app answers.
for _ in $(seq 30); do
  curl -fs -o /dev/null "http://localhost:$port/health" && break
  sleep 2
done
curl -fs -o /dev/null "http://localhost:$port/health" \
  || stop_with_message "The app does not answer. To see why, run: docker compose logs app"

docker compose exec -T app npm run -s sample-data

echo
echo "Ready on port $port."
echo "Username: demo-owner, demo-cashier or demo-kitchen"
echo "Password: SAMPLE_PASSWORD in the .env file"
