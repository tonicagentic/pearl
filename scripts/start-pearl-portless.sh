#!/usr/bin/env bash
# Start Pearl (eve) behind portless → http://pearl.localhost
set -euo pipefail
cd "$(dirname "$0")/.."

portless hosts sync || true
exec portless run --name pearl --force -- pnpm run dev:eve
