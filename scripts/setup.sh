#!/usr/bin/env bash
# Initialize a new bot project from the templates.
# Usage: ./scripts/setup.sh <project_name> <bot_username>

set -euo pipefail

PROJECT_NAME="${1:-}"
BOT_USERNAME="${2:-}"

if [ -z "$PROJECT_NAME" ] || [ -z "$BOT_USERNAME" ]; then
  echo "Usage: $0 <project_name> <bot_username>"
  echo "Example: $0 acme-store acme_store_bot"
  exit 1
fi

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"

if [ -e "$PROJECT_NAME" ]; then
  echo "Error: directory '$PROJECT_NAME' already exists."
  exit 1
fi

echo "📦 Creating $PROJECT_NAME from skill templates…"
mkdir -p "$PROJECT_NAME"/{apps,packages,scripts,.github/workflows}

# Root files
cp -r "$SKILL_DIR/templates/monorepo/." "$PROJECT_NAME/"

# Apps
cp -r "$SKILL_DIR/templates/bot" "$PROJECT_NAME/apps/bot"
cp -r "$SKILL_DIR/templates/miniapp" "$PROJECT_NAME/apps/miniapp"

# Packages
cp -r "$SKILL_DIR/templates/db" "$PROJECT_NAME/packages/db"

# Scripts
cp "$SKILL_DIR/scripts/set-webhook.ts" "$PROJECT_NAME/scripts/"
cp "$SKILL_DIR/scripts/setup-bot.ts" "$PROJECT_NAME/scripts/"
cp "$SKILL_DIR/scripts/check-bundle-size.ts" "$PROJECT_NAME/scripts/"

# Substitute placeholders
echo "🔧 Substituting placeholders…"
find "$PROJECT_NAME" -type f \( -name "*.ts" -o -name "*.tsx" -o -name "*.json" -o -name "*.toml" -o -name "*.html" -o -name "*.md" -o -name "*.yaml" -o -name "*.example" \) -print0 | \
  xargs -0 sed -i.bak \
    -e "s|{{PROJECT_NAME}}|$PROJECT_NAME|g" \
    -e "s|{{BOT_USERNAME}}|$BOT_USERNAME|g" \
    -e "s|{{BOT_DISPLAY_NAME}}|${PROJECT_NAME//-/ }|g" \
    -e "s|{{DEFAULT_LOCALE}}|en|g"

find "$PROJECT_NAME" -name "*.bak" -delete

cat > "$PROJECT_NAME/README.md" <<EOF
# $PROJECT_NAME

Telegram bot + Mini App, scaffolded from telegram-bot-builder skill.

## Setup

1. Run the BotFather flow (see \`references/botfather-flow.md\` in the skill).
2. Capture BOT_TOKEN, BOT_ID, BOT_USERNAME.
3. \`cp .env.example .env\` and fill in secrets.
4. \`pnpm install\`.
5. Set up Cloudflare KV namespaces (\`wrangler kv:namespace create SESSIONS\`) and update \`apps/bot/wrangler.toml\`.
6. Push secrets: \`wrangler secret put BOT_TOKEN\` etc.
7. Configure Mini App URL in BotFather.
8. \`pnpm tsx scripts/setup-bot.ts\` (sets bot name, description, commands).
9. \`pnpm --filter miniapp build && pnpm --filter miniapp deploy\`.
10. \`pnpm --filter bot deploy\`.
11. \`pnpm tsx scripts/set-webhook.ts\`.
12. Test in Telegram.
EOF

echo ""
echo "✅ Project created at $PROJECT_NAME/"
echo ""
echo "Next steps:"
echo "  1. cd $PROJECT_NAME"
echo "  2. Run the BotFather setup flow"
echo "  3. cp .env.example .env  (fill in secrets)"
echo "  4. pnpm install"
echo "  5. pnpm dev"
