#!/usr/bin/env bash
# Every check in one go. Needs Foundry 1.11.0 and Node 24 or newer.
# Set BSC_TESTNET_RPC_URL to include the launch test on a fork of BSC testnet.
set -euo pipefail
cd "$(dirname "$0")"
if [ -x .tools/forge ]; then PATH="$PWD/.tools:$PATH"; fi

(cd contracts && { [ -d dependencies ] || forge soldeer install; } && forge test)
(cd web && { [ -d node_modules ] || npm ci; } && npm test && npm run build)
(cd scripts && { [ -d node_modules ] || npm ci; } && npm run typecheck)
echo "ALL CHECKS PASSED"
