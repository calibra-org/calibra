#!/usr/bin/env bash
# Give a server read-only access to the private GHCR images: create (one click) a classic token with
# only `read:packages`, check that it can actually pull every raayti-* image, and write
# REGISTRY_USERNAME / REGISTRY_PASSWORD into a bootstrap config file. The token never touches the
# terminal or the repo. GitHub has no API for creating personal access tokens, so the one step left
# to a human is pressing "Generate token" on a pre-filled page.
set -euo pipefail

usage() {
    cat <<'EOF'
Usage: deploy/registry-token.sh [--config FILE] [--owner ORG] [--tag TAG] [--name NAME]
  --config FILE   bootstrap config to update (default ~/.config/raayti/staging.env)
  --owner ORG     GHCR namespace owning the images (default calibra-org)
  --tag TAG       tag to test-pull (default: RAAYTI_TAG from the config, else main-staging)
  --name NAME     token note shown on GitHub (default raayti-<env>-pull)
Steps: opens github.com/settings/tokens/new with only `read:packages` ticked → you set an expiry
and press Generate → paste the token (hidden) → the script verifies a pull of api/admin/platform/
web/caddy and writes REGISTRY_USERNAME + REGISTRY_PASSWORD (0600). Then run:
  deploy/remote.sh <host> bootstrap --yes --config FILE
EOF
}

CONFIG="$HOME/.config/raayti/staging.env" OWNER=calibra-org TAG="" NAME=""
while [ "$#" -gt 0 ]; do
    case "$1" in
        -h | --help) usage; exit 0 ;;
        --config) CONFIG="$2"; shift 2 ;;
        --owner) OWNER="$2"; shift 2 ;;
        --tag) TAG="$2"; shift 2 ;;
        --name) NAME="$2"; shift 2 ;;
        *) echo "registry-token.sh: unknown argument $1" >&2; usage >&2; exit 2 ;;
    esac
done

die() { echo "✗ $*" >&2; exit 1; }
for c in curl sed; do command -v "$c" >/dev/null || die "$c is required"; done
[ -f "$CONFIG" ] || die "config $CONFIG not found"
cfg_get() { sed -n "s/^$1=//p" "$CONFIG" | tail -1; }

ENV_NAME="$(cfg_get RAAYTI_ENV)"
[ -n "$TAG" ] || TAG="$(cfg_get RAAYTI_TAG)"
[ -n "$TAG" ] || TAG=main-staging
[ -n "$NAME" ] || NAME="raayti-${ENV_NAME:-staging}-pull"

URL="https://github.com/settings/tokens/new?scopes=read:packages&description=$NAME"
echo "1. Opening the token page (only read:packages is ticked). Make sure the browser is signed in"
echo "   as the account that should own the token (the org's deploy/bot account, not a personal one):"
echo "   $URL"
echo "   Pick an expiration, press 'Generate token', copy it."
{ command -v wslview >/dev/null && wslview "$URL"; } >/dev/null 2>&1 ||
    { command -v xdg-open >/dev/null && xdg-open "$URL"; } >/dev/null 2>&1 ||
    { command -v cmd.exe >/dev/null && cmd.exe /c start "" "${URL//&/^&}"; } >/dev/null 2>&1 || true

printf '2. Paste the token (hidden), then Enter: '
read -rs TOKEN
echo
[ -n "$TOKEN" ] || die "no token entered"
case "$TOKEN" in ghp_*) ;; *) die "that is not a classic token (ghp_…); GHCR does not accept fine-grained tokens" ;; esac
# The owner comes from the token itself, not from whichever account the local gh happens to use.
USER_LOGIN="$(curl -fsS --max-time 20 -H "Authorization: token $TOKEN" https://api.github.com/user | sed -n 's/^  "login": "\([^"]*\)".*/\1/p')" ||
    die "GitHub rejected the token"
[ -n "$USER_LOGIN" ] || die "could not read the token's account"
echo "   token belongs to $USER_LOGIN"

echo "3. Checking the token can pull each image at tag $TAG …"
fail=0
for img in api admin platform web caddy; do
    repo="$OWNER/raayti-$img"
    bearer="$(curl -fsS --max-time 20 -u "$USER_LOGIN:$TOKEN" "https://ghcr.io/token?scope=repository:$repo:pull" |
        sed -n 's/.*"token":"\([^"]*\)".*/\1/p')" || bearer=""
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -H "Authorization: Bearer $bearer" \
        -H 'Accept: application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.docker.distribution.manifest.v2+json' \
        "https://ghcr.io/v2/$repo/manifests/$TAG")"
    if [ "$code" = 200 ]; then echo "   ✓ raayti-$img:$TAG"; else echo "   ✗ raayti-$img:$TAG (HTTP $code)"; fail=1; fi
done
[ $fail = 0 ] || die "the token cannot pull every image (wrong scope, not an org member, or the tag was not built). Nothing was written."

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
grep -vE '^(REGISTRY_USERNAME|REGISTRY_PASSWORD)=' "$CONFIG" >"$tmp" || true
printf 'REGISTRY_USERNAME=%s\nREGISTRY_PASSWORD=%s\n' "$USER_LOGIN" "$TOKEN" >>"$tmp"
install -m 600 "$tmp" "$CONFIG"
unset TOKEN
echo "4. ✓ wrote REGISTRY_USERNAME=$USER_LOGIN and REGISTRY_PASSWORD (hidden) to $CONFIG (0600)."
echo "   The server logs in with it during bootstrap's 'registry' step; revoke it any time at"
echo "   https://github.com/settings/tokens (then re-run this script)."
