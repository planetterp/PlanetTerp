#!/bin/bash
# Run by .github/workflows/preview.yml: puts two already-built branches on the
# preview server at https://<branch>.<PREVIEW_DOMAIN>, times both over the
# internet, writes the speed comparison to comment.md, then removes both sites.
# Each dir holds a build: dist/, node_modules/ (production only) and package.json.
# Nothing in those dirs is run here; they're only uploaded.
#
#   PREVIEW_HOST=<server address> PREVIEW_USER=<ssh user> PREVIEW_DOMAIN=<domain> \
#     deploy.sh <head dir> <head branch> <base dir> <base branch>
set -euo pipefail
SERVER=${PREVIEW_USER:?PREVIEW_USER is not set}@${PREVIEW_HOST:?PREVIEW_HOST is not set}
DOMAIN=${PREVIEW_DOMAIN:?PREVIEW_DOMAIN is not set}
HERE=$(cd "$(dirname "$0")" && pwd)

# branch name as a subdomain: feature/Grades_v2 -> feature-grades-v2
subdomain() { echo "$1" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//' | cut -c1-40 | sed -E 's/-+$//'; }

# deploy <dir> <name>: upload a built site and start it
deploy() {
  local dir=$1 name=$2
  ssh "$SERVER" mkdir -p "/srv/previews/$name"
  rsync -az --delete --exclude .env "$dir/dist" "$dir/node_modules" "$dir/package.json" "$SERVER:/srv/previews/$name/" >&2
  ssh "$SERVER" bash -s "$name" "$DOMAIN" <<'EOF'
set -e
name=$1 domain=$2
port=$(awk -v n="$name" '$1 == n { print $2 }' /srv/previews/ports)
if [ -z "$port" ]; then
  port=$(awk 'BEGIN { p = 8099 } $2 > p { p = $2 } END { print p + 1 }' /srv/previews/ports)
  echo "$name $port" >> /srv/previews/ports
fi
printf 'HOST=127.0.0.1\nPORT=%s\nSITE_URL=https://%s.%s\n' "$port" "$name" "$domain" > "/srv/previews/$name/.env"
systemctl restart "preview@$name"
for _ in $(seq 30); do curl -fs -o /dev/null "http://127.0.0.1:$port/" && break; sleep 1; done
EOF
}

# remove <name>: stop the site and delete its files and port
remove() {
  ssh "$SERVER" "systemctl stop preview@$1; rm -rf /srv/previews/$1; sed -i '/^$1 /d' /srv/previews/ports" || true
}

head_name=$(subdomain "$2")
base_name=$(subdomain "$4")
# remove both sites when the script ends, even if a step fails
trap 'remove "$head_name"; remove "$base_name"' EXIT
deploy "$1" "$head_name"
deploy "$3" "$base_name"
node "$HERE/bench.mjs" "https://$base_name.$DOMAIN" "https://$head_name.$DOMAIN" > comment.md
