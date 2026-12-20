#!/usr/bin/env bash
# =============================================================================
# Seal sensitive local tokens (e.g. BATCH_EMBED_TOKEN) with BOTH YubiKeys + age.
# Requires: brew install age age-plugin-yubikey ykman
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SECRETS_DIR="$ROOT_DIR/secrets"
RECIPIENTS_FILE="$SECRETS_DIR/yubikey-recipients.txt"

mkdir -p "$SECRETS_DIR"
chmod 700 "$SECRETS_DIR"

echo "Detected YubiKeys:"
ykman list || true

if [[ ! -f "$RECIPIENTS_FILE" ]]; then
  echo ""
  echo "First-time setup: generating age-plugin-yubikey identities for your YubiKeys."
  echo "Run interactively (will prompt for YubiKey PIN/touch for primary + backup key):"
  echo "  age-plugin-yubikey --generate --name 'asu-atlas-primary' > '$SECRETS_DIR/yubikey-identities.txt'"
  echo "  age-plugin-yubikey --list > '$RECIPIENTS_FILE'"
  exit 0
fi

if [[ -f "$SECRETS_DIR/batch.env" ]]; then
  age --encrypt -R "$RECIPIENTS_FILE" -o "$SECRETS_DIR/batch.env.age" "$SECRETS_DIR/batch.env"
  rm -P "$SECRETS_DIR/batch.env"
  echo "Sealed $SECRETS_DIR/batch.env -> $SECRETS_DIR/batch.env.age and securely shredded plaintext."
else
  echo "No plaintext $SECRETS_DIR/batch.env found to seal."
fi
