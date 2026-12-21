#!/usr/bin/env bash
# One-shot, idempotent, resumable setup of a fresh Ubuntu 24.04 / 26.04 VPS for the Raayti stack, staging or
# production. Run as root on the server, or drive it from your machine with deploy/remote.sh.
# Everything it does is the manual sequence in RUNBOOK.md, in order, with logs. See --help.
set -Eeuo pipefail

SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
. "$SELF_DIR/lib/common.sh"
# shellcheck source=lib/probe.sh
. "$SELF_DIR/lib/probe.sh"
# shellcheck source=lib/mail.sh
. "$SELF_DIR/lib/mail.sh"
# shellcheck source=lib/diagnose.sh
. "$SELF_DIR/lib/diagnose.sh"

usage() {
    cat <<'EOF'
Usage: bootstrap.sh [command] [options]

Commands
  run (default)      set up / converge the server, step by step (resumable)
  plan               dry run: print what each step would change, change nothing (= run --dry-run)
  probe              network table: DNS / TCP / TLS / HTTP / content check / latency for apt, Docker
                     Hub (+ Iranian mirrors), the image registry, GitHub and the ACME CA
  diagnose           full diagnostics report to stdout (OS, resources, docker, compose ps, logs of
                     failing services, ports, DNS, probe table, firewall, env keys with values masked)
  status             release, containers, health, last run summary
  list-steps         the steps, in order, with their recorded state
  mail-test --to A   send one test message (through the api's mailer, or --direct into the MTA)
                     and report what the MTA did with it: sent / deferred / bounced, relay, reason.
                     Exit 0 only when the recipient's server accepted it (19 otherwise)
                       --direct     skip the api: inject straight into the MTA
                       --wait S     how long to follow the MTA log (default 90)

Configuration (precedence: flags > --config file > environment variables)
  --config FILE            KEY=VALUE file: any .env key (RAAYTI_DOMAIN, SMS_API_KEY, MEDIA_S3_*, …)
                           plus the bootstrap keys named in brackets below
  --env NAME               staging | production                                     [RAAYTI_ENV]
  --domain D               the apex, e.g. staging.raayti.com (api., console., dashboard./<slug>, and
                           shops at <slug>.<it> unless --shop-domain)              [RAAYTI_DOMAIN]
  --shop-domain D          a separate shop apex (default: the --domain apex)        [RAAYTI_SHOP_DOMAIN]
  --registry R             image registry + namespace, e.g. registry.example.ir/raayti [RAAYTI_REGISTRY]
  --tag T                  image tag to deploy (a git sha from the Images workflow)  [RAAYTI_TAG]
  --tls-mode M             http (default) | dns | files | internal                  [CADDY_TLS_MODE]
  --acme-email E           ACME account email (default ops@<domain>)                [ACME_EMAIL]
  --operator-email E       first console operator (default ops@<domain>)           [OPERATOR_EMAIL]
  --registry-user U        registry login user                                      [REGISTRY_USERNAME]
  --registry-password-file F   file holding the registry token (or env REGISTRY_PASSWORD)
  --demo-shop SLUG         provision a demo shop (default: demo-shop on staging, none on production) [DEMO_SHOP]
  --no-volta               staging: skip the Volta test shop (Digikala demo content; never on production) [STAGING_VOLTA=none]
  --no-demo-shop
  --objectstore M          auto | minio | external. auto = external when MEDIA_S3_* are set, else
                           on-box MinIO on staging (production refuses)               [OBJECTSTORE]
  --search M               auto | on | off: on-box Meilisearch for storefront search (profile
                           `search`). auto = on for staging, off for production          [SEARCH]
  --set KEY=VALUE          any .env key (repeatable)
  --deploy-dir DIR         default /srv/raayti/deploy                                [DEPLOY_DIR]
  --repo URL [--ref REF]   take deploy/ from a git clone instead of this checkout   [REPO, REF]

Mail (the on-box send-only MTA, RUNBOOK.md §Email; set these as .env keys via --set / --config)
  MAIL_HOSTNAME            HELO name = the server IP's PTR (default mail.<domain>)
  MAIL_DKIM_SELECTOR       default raayti
  MAIL_RELAYHOST           forward through an SMTP provider instead of delivering direct
  MAIL_BOUNCE_ADDRESS      where bounces go (default: discarded, logged)
  SMTP_PROBE_HOSTS         MX hosts the port-25 probe dials (default Gmail + Outlook)    [SMTP_PROBE_HOSTS]

Network / mirrors
  --mirrors M              auto (probe and decide, default) | iran (force mirrors) | none   [MIRRORS]
  --ubuntu-mirror URL      force the apt mirror, e.g. https://mirror.arvancloud.ir/ubuntu [UBUNTU_APT_MIRROR]
  --docker-apt-mirror URL  Docker CE apt repo mirror (falls back to Ubuntu's docker.io)  [DOCKER_APT_MIRROR]
  --docker-hub-mirror URL  dockerd registry-mirrors (repeatable / space-separated)       [DOCKER_HUB_MIRRORS]
  --insecure-registry H    plain-HTTP registry host:port for dockerd (rehearsal only)   [INSECURE_REGISTRIES]
  --probe-extra NAME=URL   extra probe row (repeatable)                                 [PROBE_EXTRA]

Hardening (each piece is skippable)
  --allow-untested-os      run on an Ubuntu release other than 24.04 / 26.04           [ALLOW_UNTESTED_OS]
  --skip-upgrade  --skip-ufw  --skip-swap  --skip-unattended  --skip-deploy-user  --skip-harden
  --swap-size SIZE         swap file size when RAM < 8 GB (default 4G)               [SWAP_SIZE]

Run control
  -y, --yes                never prompt; missing values are an error (exit 13)
  --json                   print a JSON summary as the last stdout line (always written to
                           /var/log/raayti/latest.json)
  -v, -x, --verbose        bash tracing into the log file (values are redacted when the log is sealed)
  --dry-run                same as the plan command
  --from STEP              start at STEP (earlier steps are not run)
  --only STEP[,STEP]       run just these steps
  --force-step STEP[,STEP] re-run steps even when recorded as done
  --tls-wait SECONDS       how long to wait for a public certificate (default 180)   [TLS_WAIT]
  -h, --help

Steps
  preflight probe system docker harden layout env registry pull datastores roles migrate seed
  operator demo release volta mail tls backups verify

Exit codes
  0 ok · 1 unexpected · 2 usage · 10 preflight · 11 network/mirror · 12 docker install ·
  13 configuration/env · 14 registry login/pull · 15 database (roles/migrations/seed/operator) ·
  16 release/health gate · 17 TLS certificate · 18 ssh (remote.sh) · 19 mail-test: not delivered ·
  20 backups (no encryption / off-box target, or the first backup failed)
  The mail step never fails a run: port 25, PTR and DNS problems are warnings + next_actions.

Files
  /var/log/raayti/bootstrap-<UTC>.log (+ bootstrap-latest.log)   full redacted log of every command
  /var/log/raayti/latest.json                                   last run summary (machine-readable)
  /var/lib/raayti/bootstrap.state                               step completion + probe decisions
  /root/raayti-credentials/                                     generated logins (root only, 0600)
  /var/lib/raayti/mail-dns.txt                                  the mail DNS records to create (+ PTR)
  <deploy-dir>/.env                                             generated env file (0600)
Secrets are never printed: generated passwords go to the files above and output names the file.

Examples
  bootstrap.sh probe --registry registry.example.ir/raayti
  bootstrap.sh plan --config staging.env
  bootstrap.sh --yes --config staging.env --json
  bootstrap.sh --only operator                 # re-run one step after fixing something
  bootstrap.sh --from release --tag <sha>
  bootstrap.sh --only mail                     # re-check port 25, PTR and the mail DNS records
  bootstrap.sh mail-test --to you@gmail.com --json
EOF
}

# ------------------------------------------------------------------------------ configuration

STEPS=(preflight probe system docker harden layout env registry pull datastores roles migrate seed operator demo release volta mail tls backups verify)
declare -A STEP_TITLE=(
    [preflight]="Preflight: OS, resources, ports"
    [probe]="Network probe and mirror choice"
    [system]="System packages (apt mirror, timeouts, base tools)"
    [docker]="Docker Engine + compose plugin + daemon.json"
    [harden]="Hardening: deploy user, firewall, unattended upgrades, swap"
    [layout]="Deploy directory"
    [env]="Environment file and secrets"
    [registry]="Image registry login and reachability"
    [pull]="Pull images"
    [datastores]="Datastores up"
    [roles]="Database roles"
    [migrate]="Migrations"
    [seed]="System reference data"
    [operator]="First console operator"
    [demo]="Demo shop"
    [release]="Release (deploy.sh)"
    [volta]="Staging test shop Volta (Digikala demo content, staging only)"
    [mail]="Mail: port 25, PTR, DKIM and DNS records (never fatal)"
    [tls]="TLS certificate"
    [backups]="Backups: nightly cron, encryption, off-box copy, first run"
    [verify]="Final health gate"
)
declare -A STEP_EXIT=(
    [preflight]=$EXIT_PREFLIGHT [probe]=$EXIT_NETWORK [system]=$EXIT_NETWORK [docker]=$EXIT_DOCKER
    [harden]=$EXIT_PREFLIGHT [layout]=$EXIT_CONFIG [env]=$EXIT_CONFIG [registry]=$EXIT_REGISTRY
    [pull]=$EXIT_REGISTRY [datastores]=$EXIT_DATABASE [roles]=$EXIT_DATABASE [migrate]=$EXIT_DATABASE
    [seed]=$EXIT_DATABASE [operator]=$EXIT_DATABASE [demo]=$EXIT_DATABASE [release]=$EXIT_HEALTH
    [volta]=$EXIT_DATABASE [mail]=$EXIT_MAIL [tls]=$EXIT_TLS [backups]=$EXIT_BACKUP [verify]=$EXIT_HEALTH
)
# Steps that always run (cheap, idempotent, or decide something) instead of being skipped when done.
# Ubuntu releases the bootstrap supports; apt suites follow the detected codename (OS_CODENAME).
SUPPORTED_UBUNTU="24.04 26.04"

ALWAYS_STEPS=" preflight probe layout env registry release volta mail tls backups verify "

# Bootstrap-only keys (never written to .env).
BOOT_KEYS=" MIRRORS UBUNTU_APT_MIRROR DOCKER_APT_MIRROR DOCKER_HUB_MIRRORS INSECURE_REGISTRIES PROBE_EXTRA
 REGISTRY_USERNAME REGISTRY_PASSWORD OPERATOR_EMAIL DEMO_SHOP STAGING_VOLTA OBJECTSTORE SEARCH REPO REF DEPLOY_DIR SWAP_SIZE
 TLS_WAIT ALLOW_UNTESTED_OS SKIP_UPGRADE SKIP_UFW SKIP_SWAP SKIP_UNATTENDED SKIP_DEPLOY_USER SKIP_HARDEN DEPLOY_USER SMTP_PROBE_HOSTS "
# Asked for when missing (interactive) or required (--yes). RAAYTI_SHOP_DOMAIN is not asked: it
# defaults to RAAYTI_DOMAIN (one apex for shops and platform, RUNBOOK.md §DNS).
PROMPT_KEYS=(RAAYTI_ENV RAAYTI_DOMAIN RAAYTI_REGISTRY RAAYTI_TAG)
# Generated when empty; never overwritten once set.
SECRET_KEYS=(APP_KEY POSTGRES_PASSWORD DB_APP_PASSWORD DB_ADMIN_PASSWORD REDIS_PASSWORD CACHE_REDIS_PASSWORD
    STOREFRONT_REVALIDATE_SECRET RECS_EXPERIMENT_SALT SMS_WEBHOOK_TOKEN MEILI_MASTER_KEY GLITCHTIP_SECRET_KEY
    GLITCHTIP_DB_PASSWORD)
# The MCP server's secrets (docs/mcp.md §2.5): 32 random bytes each, base64url, because the api and
# apps/mcp decode them as base64url and refuse anything shorter. Generated when empty; never
# overwritten once set (RUNBOOK.md §MCP server rotates them by hand, together).
MCP_SECRET_KEYS=(MCP_SERVICE_SECRET MCP_ASSERTION_KEY MCP_REQUEST_STATE_KEY)
# Changing these on a live database breaks it: a config value never replaces an existing one.
PROTECTED_KEYS=" APP_KEY POSTGRES_PASSWORD DB_APP_PASSWORD DB_ADMIN_PASSWORD "

declare -A FLAGS=() CFG=()
COMMAND=run
YES=0
JSON=0
VERBOSE=0
FROM_STEP=""
ONLY_STEPS=""
FORCE_STEPS=""
CONFIG_FILE=""
PASSWORD_FILE=""
CREDS_DIR="/root/raayti-credentials"
MAIL_TEST_TO=""
MAIL_TEST_DIRECT=0
MAIL_TEST_WAIT=90
MAIL_JSON=""

die_usage() {
    echo "bootstrap: $*" >&2
    echo "Run bootstrap.sh --help for usage." >&2
    exit "$EXIT_USAGE"
}

need_arg() { [ "$#" -ge 2 ] && [ -n "$2" ] || die_usage "$1 needs a value"; }

parse_args() {
    if [ "$#" -gt 0 ]; then
        case "$1" in
            run | plan | probe | diagnose | status | list-steps | mail-test) COMMAND="$1"; shift ;;
            help) usage; exit 0 ;;
        esac
    fi
    while [ "$#" -gt 0 ]; do
        case "$1" in
            -h | --help) usage; exit 0 ;;
            -y | --yes) YES=1 ;;
            --json) JSON=1 ;;
            -v | -x | --verbose) VERBOSE=1 ;;
            --dry-run) COMMAND=plan ;;
            --config) need_arg "$@"; CONFIG_FILE="$2"; shift ;;
            --env) need_arg "$@"; FLAGS[RAAYTI_ENV]="$2"; shift ;;
            --domain) need_arg "$@"; FLAGS[RAAYTI_DOMAIN]="$2"; shift ;;
            --shop-domain) need_arg "$@"; FLAGS[RAAYTI_SHOP_DOMAIN]="$2"; shift ;;
            --registry) need_arg "$@"; FLAGS[RAAYTI_REGISTRY]="${2%/}"; shift ;;
            --tag) need_arg "$@"; FLAGS[RAAYTI_TAG]="$2"; shift ;;
            --tls-mode) need_arg "$@"; FLAGS[CADDY_TLS_MODE]="$2"; shift ;;
            --acme-email) need_arg "$@"; FLAGS[ACME_EMAIL]="$2"; shift ;;
            --operator-email) need_arg "$@"; FLAGS[OPERATOR_EMAIL]="$2"; shift ;;
            --registry-user) need_arg "$@"; FLAGS[REGISTRY_USERNAME]="$2"; shift ;;
            --registry-password-file) need_arg "$@"; PASSWORD_FILE="$2"; shift ;;
            --demo-shop) need_arg "$@"; FLAGS[DEMO_SHOP]="$2"; shift ;;
            --no-demo-shop) FLAGS[DEMO_SHOP]="none" ;;
            --no-volta) FLAGS[STAGING_VOLTA]="none" ;;
            --objectstore) need_arg "$@"; FLAGS[OBJECTSTORE]="$2"; shift ;;
            --search) need_arg "$@"; FLAGS[SEARCH]="$2"; shift ;;
            --set)
                need_arg "$@"
                [[ "$2" =~ ^[A-Z][A-Z0-9_]*= ]] || die_usage "--set wants KEY=VALUE, got '$2'"
                FLAGS[${2%%=*}]="${2#*=}"
                shift
                ;;
            --deploy-dir) need_arg "$@"; FLAGS[DEPLOY_DIR]="$2"; shift ;;
            --to) need_arg "$@"; MAIL_TEST_TO="$2"; shift ;;
            --direct) MAIL_TEST_DIRECT=1 ;;
            --wait) need_arg "$@"; MAIL_TEST_WAIT="$2"; shift ;;
            --repo) need_arg "$@"; FLAGS[REPO]="$2"; shift ;;
            --ref) need_arg "$@"; FLAGS[REF]="$2"; shift ;;
            --mirrors) need_arg "$@"; FLAGS[MIRRORS]="$2"; shift ;;
            --mirrors=*) FLAGS[MIRRORS]="${1#*=}" ;;
            --ubuntu-mirror) need_arg "$@"; FLAGS[UBUNTU_APT_MIRROR]="${2%/}"; shift ;;
            --docker-apt-mirror) need_arg "$@"; FLAGS[DOCKER_APT_MIRROR]="${2%/}"; shift ;;
            --docker-hub-mirror) need_arg "$@"; FLAGS[DOCKER_HUB_MIRRORS]="${FLAGS[DOCKER_HUB_MIRRORS]:+${FLAGS[DOCKER_HUB_MIRRORS]} }${2%/}"; shift ;;
            --insecure-registry) need_arg "$@"; FLAGS[INSECURE_REGISTRIES]="${FLAGS[INSECURE_REGISTRIES]:+${FLAGS[INSECURE_REGISTRIES]} }$2"; shift ;;
            --probe-extra) need_arg "$@"; FLAGS[PROBE_EXTRA]="${FLAGS[PROBE_EXTRA]:+${FLAGS[PROBE_EXTRA]} }$2"; shift ;;
            --allow-untested-os) FLAGS[ALLOW_UNTESTED_OS]=1 ;;
            --skip-upgrade) FLAGS[SKIP_UPGRADE]=1 ;;
            --skip-ufw) FLAGS[SKIP_UFW]=1 ;;
            --skip-swap) FLAGS[SKIP_SWAP]=1 ;;
            --skip-unattended) FLAGS[SKIP_UNATTENDED]=1 ;;
            --skip-deploy-user) FLAGS[SKIP_DEPLOY_USER]=1 ;;
            --skip-harden) FLAGS[SKIP_HARDEN]=1 ;;
            --swap-size) need_arg "$@"; FLAGS[SWAP_SIZE]="$2"; shift ;;
            --tls-wait) need_arg "$@"; FLAGS[TLS_WAIT]="$2"; shift ;;
            --from) need_arg "$@"; FROM_STEP="$2"; shift ;;
            --only) need_arg "$@"; ONLY_STEPS="${2//,/ }"; shift ;;
            --force-step) need_arg "$@"; FORCE_STEPS="$FORCE_STEPS ${2//,/ }"; shift ;;
            *) die_usage "unknown option '$1'" ;;
        esac
        shift
    done
    local s
    for s in $FROM_STEP $ONLY_STEPS $FORCE_STEPS; do
        [[ " ${STEPS[*]} " == *" $s "* ]] || die_usage "unknown step '$s' (bootstrap.sh list-steps)"
    done
}

# Reads KEY=VALUE lines without evaluating anything; quotes around values are stripped.
load_config() {
    local line key value k
    if [ -n "$CONFIG_FILE" ]; then
        [ -r "$CONFIG_FILE" ] || die_usage "config file $CONFIG_FILE is not readable"
        while IFS= read -r line || [ -n "$line" ]; do
            line="${line%$'\r'}"
            [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?([A-Z][A-Z0-9_]*)=(.*)$ ]] || continue
            key="${BASH_REMATCH[2]}"
            value="${BASH_REMATCH[3]}"
            value="${value#\"}" && value="${value%\"}"
            value="${value#\'}" && value="${value%\'}"
            CFG[$key]="$value"
        done <"$CONFIG_FILE"
    fi
    for k in "${!FLAGS[@]}"; do CFG[$k]="${FLAGS[$k]}"; done
    return 0
}

# cfg KEY [default]: flag/config value, else (bootstrap keys and REGISTRY_PASSWORD only) the
# environment, else the default.
cfg() {
    local key="$1" default="${2:-}"
    if [ -n "${CFG[$key]+set}" ]; then
        printf '%s' "${CFG[$key]}"
    elif [[ "$BOOT_KEYS" == *" $key "* ]] && [ -n "${!key:-}" ]; then
        printf '%s' "${!key}"
    else
        printf '%s' "$default"
    fi
}

is_on() { case "$(cfg "$1")" in 1 | true | yes | on) return 0 ;; *) return 1 ;; esac; }

# ------------------------------------------------------------------------------ run bookkeeping

CUR_STEP=""
STEP_START=0
RUN_STARTED="$(ts)"
STEP_JSON=()
NEXT_ACTIONS=()
URLS=()
CRED_FILES=()
SUMMARY_WRITTEN=0
FINAL_STATUS="ok"
FINAL_CODE=0

next_action() { NEXT_ACTIONS+=("$*"); }

record_step() {
    local name="$1" status="$2" code="$3" note="${4:-}" dur=$(($(date +%s) - STEP_START))
    STEP_JSON+=("{\"name\":$(json_str "$name"),\"status\":$(json_str "$status"),\"duration_s\":$dur,\"exit_code\":$code,\"note\":$(json_str "$note")}")
    printf '%s step %s %s exit=%s duration=%ss %s\n' "$(ts)" "$name" "$status" "$code" "$dur" "$note"
}

write_summary() {
    [ "$SUMMARY_WRITTEN" = 1 ] && return 0
    SUMMARY_WRITTEN=1
    local json joined
    joined="$(IFS=,; echo "${STEP_JSON[*]:-}")"
    json="{\"command\":$(json_str "$COMMAND"),\"status\":$(json_str "$FINAL_STATUS"),\"exit_code\":$FINAL_CODE"
    json+=",\"started\":$(json_str "$RUN_STARTED"),\"finished\":$(json_str "$(ts)")"
    json+=",\"environment\":$(json_str "${ENV_NAME:-}"),\"domain\":$(json_str "${DOMAIN:-}"),\"shop_domain\":$(json_str "${SHOP_DOMAIN:-}")"
    json+=",\"tag\":$(json_str "${TAG:-}"),\"deploy_dir\":$(json_str "${DEPLOY_DIR:-}"),\"env_file\":$(json_str "${ENV_FILE:-}")"
    json+=",\"log_file\":$(json_str "${LOG_FILE:-}")"
    json+=",\"mirrors\":{\"ubuntu_apt\":$(json_str "${PICK_UBUNTU_MIRROR:-}"),\"docker_apt\":$(json_str "${PICK_DOCKER_APT:-}"),\"docker_hub\":$(json_str "${PICK_HUB_MIRRORS:-}"),\"alpine\":$(json_str "${PICK_APK_MIRROR:-}")}"
    json+=",\"urls\":[$(_json_list "${URLS[@]:-}")],\"credential_files\":[$(_json_list "${CRED_FILES[@]:-}")]"
    json+="${MAIL_JSON:+,\"mail\":$MAIL_JSON}"
    json+=",\"next_actions\":[$(_json_list "${NEXT_ACTIONS[@]:-}")],\"steps\":[${joined}]}"
    if [ "$DRY_RUN" != 1 ] && [ -d "$RAAYTI_LOG_DIR" ]; then
        (umask 077 && printf '%s\n' "$json" | redact >"$RAAYTI_LOG_DIR/bootstrap-${LOG_STAMP:-run}.json")
        ln -sfn "bootstrap-${LOG_STAMP:-run}.json" "$RAAYTI_LOG_DIR/latest.json"
    fi
    printf '%s summary %s\n' "$(ts)" "$json" | redact
    if [ "$JSON" = 1 ]; then printf '%s\n' "$json" | redact >&3; fi
}

_json_list() {
    local first=1 item
    for item in "$@"; do
        [ -n "$item" ] || continue
        [ $first = 1 ] || printf ','
        first=0
        json_str "$item"
    done
}

# fail <exit-code> <message…>: explicit, classified failure of the current step.
fail() {
    local code="$1"
    shift
    err "${CUR_STEP:+[$CUR_STEP] }$*"
    finish_failure "$code" "$*"
}

finish_failure() {
    local code="$1" msg="$2"
    trap - ERR
    set +e
    [ -n "$CUR_STEP" ] && record_step "$CUR_STEP" failed "$code" "$msg"
    FINAL_STATUS="failed"
    FINAL_CODE="$code"
    if [ "$LOG_MODE" = quiet ] && [ -n "$LOG_FILE" ] && [ "$DRY_RUN" != 1 ]; then
        info "last log lines:"
        tail -n 25 "$LOG_FILE" | redact | sed 's/^/    /' >&3
        printf '\n%s ==== diagnostics after failure ====\n' "$(ts)"
        diag_report "${DEPLOY_DIR:-/srv/raayti/deploy}"
        info "diagnostics appended to $LOG_FILE"
    fi
    next_action "Read $RAAYTI_LOG_DIR/bootstrap-latest.log, fix the cause, then re-run: bootstrap.sh --from ${CUR_STEP:-preflight}"
    info "log: ${LOG_FILE:-none}   resume: bootstrap.sh --from ${CUR_STEP:-preflight}"
    write_summary
    exit "$code"
}

on_err() {
    local rc="$1" line="$2" cmd="$3"
    # Command substitutions inherit the trap; only the top-level shell reports.
    [ "${BASHPID:-$$}" = "$$" ] || exit "$rc"
    local code="${STEP_EXIT[${CUR_STEP:-preflight}]:-$EXIT_GENERIC}"
    err "step '${CUR_STEP:-?}' failed at line $line (exit $rc): $(printf '%s' "$cmd" | redact)"
    finish_failure "$code" "line $line: command exited $rc"
}

on_exit() {
    local rc=$?
    if [ "$SUMMARY_WRITTEN" = 0 ]; then
        [ "$rc" = 0 ] || { FINAL_STATUS=failed; FINAL_CODE=$rc; }
        write_summary 2>/dev/null || true
    fi
    log_seal
}

# ------------------------------------------------------------------------------ helpers

DEPLOY_DIR=""
ENV_FILE=""
ENV_NAME=""
DOMAIN=""
SHOP_DOMAIN=""
TAG=""

plan() { say "  plan: $*"; }

compose() { docker compose --project-directory "$DEPLOY_DIR" -f "$DEPLOY_DIR/compose.yaml" "$@"; }

apt_get() {
    DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get -y -q \
        -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold "$@"
}

# write_file <path> <mode>  (content on stdin): writes only when the content changes; dry-run prints.
write_file() {
    local path="$1" mode="$2" tmp
    tmp="$(mktemp)"
    cat >"$tmp"
    if [ -f "$path" ] && cmp -s "$tmp" "$path"; then
        rm -f "$tmp"
        return 1
    fi
    if [ "$DRY_RUN" = 1 ]; then
        plan "write $path"
        rm -f "$tmp"
        return 0
    fi
    install -D -m "$mode" "$tmp" "$path"
    rm -f "$tmp"
    printf '%s wrote %s\n' "$(ts)" "$path"
}

gen_secret() { openssl rand -hex "${1:-24}"; }
# 32 random bytes as unpadded base64url (43 characters).
gen_b64url_secret() { openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n'; }

load_env_vars() {
    ENV_FILE="${ENV_FILE:-$DEPLOY_DIR/.env}"
    ENV_FILE_FOR_REDACT="$ENV_FILE"
    if [ -r "$ENV_FILE" ]; then
        ENV_NAME="$(env_get "$ENV_FILE" RAAYTI_ENV)"
        DOMAIN="$(env_get "$ENV_FILE" RAAYTI_DOMAIN)"
        SHOP_DOMAIN="$(env_get "$ENV_FILE" RAAYTI_SHOP_DOMAIN)"
        SHOP_DOMAIN="${SHOP_DOMAIN:-$DOMAIN}"
        TAG="$(env_get "$ENV_FILE" RAAYTI_TAG)"
    fi
    [ -n "$(cfg RAAYTI_TAG)" ] && TAG="$(cfg RAAYTI_TAG)"
    [ -n "${DEMO_SLUG:-}" ] || DEMO_SLUG="$(state_get demo.slug)"
    return 0
}

https_port() { local p; p="$(env_get "$ENV_FILE" HTTPS_PORT)"; printf '%s' "${p:-443}"; }

# edge_get <host> <path> [curl args…]: HTTPS through this box's own Caddy; prints the status code.
edge_get() {
    local host="$1" path="$2" port
    shift 2
    port="$(https_port)"
    curl -sS -o /dev/null -w '%{http_code}' --connect-timeout 5 --max-time 20 \
        --resolve "$host:$port:127.0.0.1" "$@" "https://$host:$port$path" 2>/dev/null || true
}

tls_insecure_flag() { [ "$(env_get "$ENV_FILE" CADDY_TLS_MODE)" = internal ] && printf -- '-k' || printf -- '-s'; }

ensure_picks() {
    export_probe_inputs
    if [ -n "${PICKS_LOADED:-}" ]; then return 0; fi
    if [ -n "$(state_get probe.at)" ]; then
        PICK_UBUNTU_MIRROR="$(state_get probe.ubuntu_apt)"
        PICK_DOCKER_APT="$(state_get probe.docker_apt)"
        PICK_HUB_MIRRORS="$(state_get probe.docker_hub)"
        PICK_APK_MIRROR="$(state_get probe.apk)"
    else
        probe_run
    fi
    PICKS_LOADED=1
}

export_probe_inputs() {
    MIRRORS="$(cfg MIRRORS auto)"
    UBUNTU_APT_MIRROR="$(cfg UBUNTU_APT_MIRROR)"
    DOCKER_APT_MIRROR="$(cfg DOCKER_APT_MIRROR)"
    DOCKER_HUB_MIRRORS="$(cfg DOCKER_HUB_MIRRORS)"
    INSECURE_REGISTRIES="$(cfg INSECURE_REGISTRIES)"
    PROBE_EXTRA="$(cfg PROBE_EXTRA)"
    SMTP_PROBE_HOSTS="$(cfg SMTP_PROBE_HOSTS)"
    RAAYTI_REGISTRY_FOR_PROBE="$(cfg RAAYTI_REGISTRY "$(env_get "${ENV_FILE:-/dev/null}" RAAYTI_REGISTRY)")"
    CADDY_ACME_CA_FOR_PROBE="$(cfg CADDY_ACME_CA "$(env_get "${ENV_FILE:-/dev/null}" CADDY_ACME_CA)")"
    case "$MIRRORS" in auto | iran | none) ;; *) die_usage "--mirrors must be auto, iran or none" ;; esac
}

# ------------------------------------------------------------------------------ steps

step_preflight() {
    [ "$(id -u)" = 0 ] || fail "$EXIT_PREFLIGHT" "run as root (sudo bootstrap.sh …)"
    local id ver mem_kb disk_kb arch
    id="$(env_get /etc/os-release ID)"
    ver="$(env_get /etc/os-release VERSION_ID)"
    command -v apt-get >/dev/null || fail "$EXIT_PREFLIGHT" "not an apt-based system ($id $ver); Ubuntu $SUPPORTED_UBUNTU LTS is the target"
    if [ "$id" = ubuntu ] && [[ " $SUPPORTED_UBUNTU " == *" $ver "* ]]; then
        ok "Ubuntu $ver ($OS_CODENAME)"
    elif is_on ALLOW_UNTESTED_OS; then
        warn "OS is $id $ver ($OS_CODENAME) — tested on Ubuntu $SUPPORTED_UBUNTU only; continuing (--allow-untested-os)"
    else
        fail "$EXIT_PREFLIGHT" "OS is $id $ver — tested on Ubuntu $SUPPORTED_UBUNTU only; pass --allow-untested-os to try anyway"
    fi
    arch="$(uname -m)"
    case "$arch" in x86_64 | aarch64) info "arch $arch" ;; *) fail "$EXIT_PREFLIGHT" "unsupported architecture $arch" ;; esac
    mem_kb="$(awk '/^MemTotal:/{print $2}' /proc/meminfo)"
    if [ "$mem_kb" -lt 3500000 ]; then
        warn "RAM $((mem_kb / 1024)) MB — below 4 GB the stack will swap heavily (8 GB recommended)"
    elif [ "$mem_kb" -lt 7500000 ]; then
        info "RAM $((mem_kb / 1024)) MB — fine for staging; a swap file will be added (8 GB recommended for production)"
    else
        info "RAM $((mem_kb / 1024)) MB"
    fi
    disk_kb="$(df -Pk / | awk 'NR==2{print $4}')"
    if [ "$disk_kb" -lt 8000000 ]; then
        fail "$EXIT_PREFLIGHT" "only $((disk_kb / 1024 / 1024)) GB free on / — need at least 8 GB (80 GB recommended)"
    elif [ "$disk_kb" -lt 25000000 ]; then
        warn "$((disk_kb / 1024 / 1024)) GB free on / — images, Postgres and backups want 40 GB+"
    else
        info "$((disk_kb / 1024 / 1024)) GB free on /"
    fi
    if ! command -v curl >/dev/null || ! command -v ss >/dev/null || [ ! -e /etc/ssl/certs/ca-certificates.crt ]; then
        if [ "$DRY_RUN" = 1 ]; then plan "install curl + ca-certificates + iproute2"; else
            info "installing curl + ca-certificates + iproute2 (needed by the probe and the port check)"
            x retry 3 5 apt_get -o Acquire::http::Timeout=20 -o Acquire::https::Timeout=20 update ||
                fail "$EXIT_NETWORK" "apt-get update failed before the probe — see the log for the host that failed; try --ubuntu-mirror http://ir.archive.ubuntu.com/ubuntu"
            x retry 3 5 apt_get install --no-install-recommends curl ca-certificates iproute2 ||
                fail "$EXIT_NETWORK" "could not install curl"
        fi
    fi
    local port holder
    if ! command -v ss >/dev/null; then
        warn "ss not available (dry run on a minimal image) — port check skipped"
        return 0
    fi
    for port in 80 443; do
        holder="$(ss -ltnpH "sport = :$port" 2>/dev/null | grep -o 'users:(("[^"]*"' | head -1 | sed 's/users:(("//; s/"$//')" || true
        if [ -n "$holder" ] && [ "$holder" != docker-proxy ] && [ "$holder" != dockerd ]; then
            fail "$EXIT_PREFLIGHT" "port $port is taken by '$holder' — Caddy must own 80/443 (stop/disable it, e.g. systemctl disable --now $holder)"
        fi
    done
    info "ports 80/443 free (or held by this stack)"
    return 0
}

step_probe() {
    export_probe_inputs
    probe_run
    PICKS_LOADED=1
    local row
    while IFS= read -r row; do info "$row"; done < <(probe_print_table)
    say "  decisions (mirrors=$MIRRORS):"
    say "    ubuntu apt  → ${PICK_UBUNTU_MIRROR:-image default (upstream)}"
    say "    docker apt  → $PICK_DOCKER_APT$([ "$PICK_DOCKER_APT" = distro ] && echo " (Ubuntu docker.io + docker-compose-v2 packages)")"
    say "    docker hub  → ${PICK_HUB_MIRRORS:-upstream registry-1.docker.io}"
    say "    alpine apk  → ${PICK_APK_MIRROR:-upstream dl-cdn.alpinelinux.org}"
    state_set probe.at "$(ts)"
    state_set probe.ubuntu_apt "$PICK_UBUNTU_MIRROR"
    state_set probe.docker_apt "$PICK_DOCKER_APT"
    state_set probe.docker_hub "$PICK_HUB_MIRRORS"
    state_set probe.apk "$PICK_APK_MIRROR"
    local bad
    bad="$(probe_print_table | awk '$1 == "raayti-registry" && $2 == "fail"')"
    if [ -n "$bad" ]; then
        warn "the image registry ${RAAYTI_REGISTRY_FOR_PROBE%%/*} is not reachable from this server: $(_probe_note raayti-registry)"
        warn "GHCR/Docker Hub can be slow or blocked from Iran — consider an in-country registry (RUNBOOK.md §Iran network notes)"
    fi
    if [ "$MIRRORS" = iran ] && [ -z "$PICK_HUB_MIRRORS" ]; then
        fail "$EXIT_NETWORK" "--mirrors iran but no Docker Hub mirror passed its content check (see the probe table)"
    fi
    return 0
}

step_system() {
    ensure_picks
    write_file /etc/apt/apt.conf.d/80raayti-network 0644 <<'EOF' || true
// Written by raayti bootstrap.sh: never hang on a stalled mirror.
Acquire::http::Timeout "20";
Acquire::https::Timeout "20";
Acquire::Retries "3";
Acquire::ForceIPv4 "true";
EOF
    if [ -n "$PICK_UBUNTU_MIRROR" ]; then
        local src=/etc/apt/sources.list.d/ubuntu.sources
        if [ -f "$src" ]; then
            [ -f "$src.raayti-orig" ] || { [ "$DRY_RUN" = 1 ] || cp -a "$src" "$src.raayti-orig"; }
            if sed -E "s#^URIs:.*#URIs: $PICK_UBUNTU_MIRROR/#" "$src" | write_file "$src" 0644; then
                info "apt mirror → $PICK_UBUNTU_MIRROR (original kept as $src.raayti-orig)"
            else
                info "apt mirror already $PICK_UBUNTU_MIRROR"
            fi
        elif [ -f /etc/apt/sources.list ]; then
            [ -f /etc/apt/sources.list.raayti-orig ] || { [ "$DRY_RUN" = 1 ] || cp -a /etc/apt/sources.list /etc/apt/sources.list.raayti-orig; }
            sed -E "s#https?://[^ ]+/ubuntu/?#$PICK_UBUNTU_MIRROR/#" /etc/apt/sources.list | write_file /etc/apt/sources.list 0644 || true
        fi
    fi
    if [ "$DRY_RUN" = 1 ]; then
        plan "apt-get update; $(is_on SKIP_UPGRADE && echo "no upgrade" || echo "apt-get upgrade"); install base packages; timezone UTC"
        return 0
    fi
    x retry 3 5 apt_get update || fail "$EXIT_NETWORK" "apt-get update failed: $(grep -hoE '(Could not connect to|Failed to fetch|Connection timed out|Unable to connect to) [^ ]+' "$LOG_FILE" | tail -1). Try --ubuntu-mirror"
    if ! is_on SKIP_UPGRADE; then x retry 2 10 apt_get upgrade || fail "$EXIT_NETWORK" "apt-get upgrade failed"; fi
    x retry 3 5 apt_get install --no-install-recommends ca-certificates curl gnupg jq openssl git tar gzip \
        iproute2 bind9-dnsutils ufw unattended-upgrades age rsync rclone cron ||
        fail "$EXIT_NETWORK" "installing base packages failed"
    configure_resolver
    if command -v timedatectl >/dev/null && timedatectl >/dev/null 2>&1; then
        x timedatectl set-timezone UTC || warn "could not set the timezone"
    else
        x ln -sf /usr/share/zoneinfo/UTC /etc/localtime
    fi
    return 0
}

# The upstream resolvers a VPS gets (the ISP's) drop a query now and then. Every container resolves
# through Docker's DNS, which forwards to systemd-resolved, so a dropped answer for the media bucket
# became a broken image (getaddrinfo EAI_AGAIN). resolved keeps a stale answer for a day and serves it
# when the upstream fails, and asks public resolvers when the ISP's are down.
configure_resolver() {
    systemctl is-active --quiet systemd-resolved 2>/dev/null || { info "resolver: systemd-resolved not running, left alone"; return 0; }
    if write_file /etc/systemd/resolved.conf.d/80-raayti.conf 0644 <<'CONF'; then
# Written by raayti bootstrap.sh: serve the last good answer when the upstream resolver fails.
[Resolve]
Cache=yes
StaleRetentionSec=1d
FallbackDNS=1.1.1.1 8.8.8.8 9.9.9.9
CONF
        [ "$DRY_RUN" = 1 ] || x systemctl restart systemd-resolved || warn "could not restart systemd-resolved"
        ok "resolver: stale answers kept for a day"
    fi
    return 0
}

docker_ready() { command -v docker >/dev/null && docker compose version >/dev/null 2>&1 && docker info >/dev/null 2>&1; }

install_docker_ce() {
    local base="$1"
    [ "$base" = upstream ] && base="$DOCKER_APT_UPSTREAM"
    x install -m 0755 -d /etc/apt/keyrings
    x retry 3 5 curl -fsSL --connect-timeout 10 --max-time 60 "$base/gpg" -o /etc/apt/keyrings/docker.asc || return 1
    x chmod a+r /etc/apt/keyrings/docker.asc
    write_file /etc/apt/sources.list.d/docker.sources 0644 <<EOF || true
Types: deb
URIs: $base
Suites: $OS_CODENAME
Components: stable
Signed-By: /etc/apt/keyrings/docker.asc
EOF
    x retry 3 5 apt_get update || return 1
    x retry 2 10 apt_get install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
}

step_docker() {
    ensure_picks
    if docker_ready; then
        info "docker present: $(docker version --format '{{.Server.Version}}' 2>/dev/null), compose $(docker compose version --short 2>/dev/null)"
    elif [ "$DRY_RUN" = 1 ]; then
        plan "install Docker from: $PICK_DOCKER_APT"
    else
        local installed=0
        if [ "$PICK_DOCKER_APT" != distro ]; then
            info "installing Docker CE from ${PICK_DOCKER_APT/upstream/$DOCKER_APT_UPSTREAM}"
            if install_docker_ce "$PICK_DOCKER_APT"; then installed=1; else
                warn "Docker CE apt repo failed — falling back to Ubuntu's docker.io packages"
                rm -f /etc/apt/sources.list.d/docker.sources
            fi
        fi
        if [ $installed = 0 ]; then
            x retry 3 5 apt_get update || true
            x retry 2 10 apt_get install docker.io docker-compose-v2 || fail "$EXIT_DOCKER" "installing docker.io + docker-compose-v2 failed"
        fi
    fi
    configure_daemon
    if [ "$DRY_RUN" != 1 ]; then
        x systemctl enable --now docker || fail "$EXIT_DOCKER" "could not start dockerd (systemctl status docker)"
        docker_ready || fail "$EXIT_DOCKER" "docker or the compose plugin is not working (docker compose version)"
        ok "docker $(docker version --format '{{.Server.Version}}'), compose $(docker compose version --short)"
    fi
    return 0
}

# Merges our keys into /etc/docker/daemon.json, validates the result, keeps a backup and restores it
# if dockerd does not come back (a bad daemon.json stops dockerd from starting at all).
configure_daemon() {
    local cur=/etc/docker/daemon.json new mirrors_json insecure_json
    command -v jq >/dev/null || { [ "$DRY_RUN" = 1 ] && { plan "write $cur"; return 0; }; x apt_get install jq; }
    # shellcheck disable=SC2086 # space-separated lists, one item per line
    mirrors_json="$(printf '%s\n' $PICK_HUB_MIRRORS | jq -R . | jq -sc 'map(select(length > 0))')"
    # shellcheck disable=SC2086
    insecure_json="$(printf '%s\n' $INSECURE_REGISTRIES | jq -R . | jq -sc 'map(select(length > 0))')"
    new="$(mktemp)"
    { [ -s "$cur" ] && cat "$cur" || echo '{}'; } | jq --argjson m "$mirrors_json" --argjson i "$insecure_json" '
        . + {"log-driver": "json-file", "log-opts": {"max-size": "20m", "max-file": "5"},
             "live-restore": true, "userland-proxy": false}
        | if ($m | length) > 0 then .["registry-mirrors"] = $m else . end
        | if ($i | length) > 0 then .["insecure-registries"] = (((.["insecure-registries"] // []) + $i) | unique) else . end' >"$new" ||
        fail "$EXIT_DOCKER" "could not build daemon.json (is the existing $cur valid JSON?)"
    if [ -s "$cur" ] && jq -S . "$cur" 2>/dev/null | cmp -s - <(jq -S . "$new"); then
        info "daemon.json unchanged"
        rm -f "$new"
        return 0
    fi
    if [ "$DRY_RUN" = 1 ]; then
        plan "write $cur: $(jq -c . "$new")"
        rm -f "$new"
        return 0
    fi
    jq -e . "$new" >/dev/null || fail "$EXIT_DOCKER" "generated daemon.json is not valid JSON"
    if command -v dockerd >/dev/null && dockerd --help 2>&1 | grep -q -- '--validate'; then
        x dockerd --validate --config-file "$new" || fail "$EXIT_DOCKER" "dockerd rejects the generated daemon.json (left $cur untouched)"
    fi
    local backup=""
    if [ -f "$cur" ]; then
        backup="$cur.raayti-bak-$(date -u +%Y%m%dT%H%M%SZ)"
        x cp -a "$cur" "$backup"
    fi
    x install -D -m 0644 "$new" "$cur"
    rm -f "$new"
    printf '%s daemon.json now: %s\n' "$(ts)" "$(jq -c . "$cur")"
    if command -v systemctl >/dev/null && systemctl is-enabled docker >/dev/null 2>&1; then
        x systemctl restart docker || true
        local i
        for i in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 1; done
        if ! docker info >/dev/null 2>&1; then
            if [ -n "$backup" ]; then
                x cp -a "$backup" "$cur"
            else
                x rm -f "$cur"
            fi
            x systemctl restart docker || true
            fail "$EXIT_DOCKER" "dockerd did not start with the new daemon.json — restored the previous file (journalctl -u docker)"
        fi
        ok "daemon.json applied (registry-mirrors: ${PICK_HUB_MIRRORS:-none})"
    fi
}

step_harden() {
    if is_on SKIP_HARDEN; then info "skipped (--skip-harden)"; return 0; fi
    local user
    user="$(cfg DEPLOY_USER deploy)"
    if is_on SKIP_DEPLOY_USER; then info "deploy user: skipped"; else
        if id "$user" >/dev/null 2>&1; then info "user $user exists"; else x useradd -m -s /bin/bash "$user"; fi
        if [ "$DRY_RUN" != 1 ]; then
            getent group docker >/dev/null && x usermod -aG docker "$user"
            if [ -s /root/.ssh/authorized_keys ] && [ ! -s "/home/$user/.ssh/authorized_keys" ]; then
                x install -d -m 700 -o "$user" -g "$user" "/home/$user/.ssh"
                x install -m 600 -o "$user" -g "$user" /root/.ssh/authorized_keys "/home/$user/.ssh/authorized_keys"
            fi
            x install -d -m 2770 -o root -g "$user" "$RAAYTI_LOG_DIR"
        fi
        ok "user $user (docker group; runs ./deploy.sh over ssh)"
    fi
    if is_on SKIP_UFW; then info "ufw: skipped"; else
        local ports p
        ports="$(ss -ltnpH 2>/dev/null | awk '/"sshd"/{n=split($4, a, ":"); print a[n]}' | sort -u | tr '\n' ' ')" || true
        [ -n "$ports" ] || ports=22
        for p in $ports; do x ufw allow "$p/tcp" comment ssh; done
        x ufw allow 80/tcp comment http
        x ufw allow 443/tcp comment https
        x ufw allow 443/udp comment http3
        x ufw --force enable || fail "$EXIT_PREFLIGHT" "ufw enable failed"
        ok "ufw: allow ssh ($ports) 80 443 (undo: ufw disable)"
    fi
    if is_on SKIP_UNATTENDED; then info "unattended-upgrades: skipped"; else
        write_file /etc/apt/apt.conf.d/20auto-upgrades 0644 <<'EOF' || true
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
        ok "unattended security upgrades on (no automatic reboot)"
    fi
    if is_on SKIP_SWAP; then info "swap: skipped"; else
        local mem_kb
        mem_kb="$(awk '/^MemTotal:/{print $2}' /proc/meminfo)"
        if [ -n "$(swapon --show --noheadings 2>/dev/null)" ]; then
            info "swap already present"
        elif [ "$mem_kb" -ge 7500000 ]; then
            info "RAM ≥ 8 GB — no swap file"
        else
            local size
            size="$(cfg SWAP_SIZE 4G)"
            x fallocate -l "$size" /swapfile
            x chmod 600 /swapfile
            x mkswap /swapfile
            x swapon /swapfile
            grep -q '^/swapfile ' /etc/fstab || { [ "$DRY_RUN" = 1 ] || echo '/swapfile none swap sw 0 0' >>/etc/fstab; }
            printf 'vm.swappiness=10\n' | write_file /etc/sysctl.d/99-raayti-swap.conf 0644 && x sysctl -p /etc/sysctl.d/99-raayti-swap.conf || true
            ok "swap file /swapfile ($size)"
        fi
    fi
    return 0
}

step_layout() {
    local src="$SELF_DIR" tmp=""
    if [ -n "$(cfg REPO)" ]; then
        tmp="$(mktemp -d)"
        if [ "$DRY_RUN" = 1 ]; then plan "git clone $(cfg REPO) ($(cfg REF main)) → $DEPLOY_DIR"; return 0; fi
        x timeout 300 git clone --depth 1 --branch "$(cfg REF main)" --filter=blob:none --sparse "$(cfg REPO)" "$tmp/repo" ||
            fail "$EXIT_NETWORK" "git clone of $(cfg REPO) failed (see the log; GitHub is normally reachable from Iran)"
        x git -C "$tmp/repo" sparse-checkout set deploy
        src="$tmp/repo/deploy"
    fi
    if [ "$(realpath "$src")" = "$(realpath -m "$DEPLOY_DIR")" ]; then
        ok "running from $DEPLOY_DIR"
    elif [ "$DRY_RUN" = 1 ]; then
        plan "copy $src → $DEPLOY_DIR (keeps .env, .release*, caddy certs and sites)"
    else
        x install -d -m 755 "$DEPLOY_DIR"
        tar -C "$src" --exclude=./.env --exclude=./.release --exclude=./.release.previous --exclude=./.runs \
            --exclude='./rehearsal/.state' --exclude='./caddy/certs/*.pem' --exclude='./caddy/sites/*.caddy' -cf - . |
            tar -C "$DEPLOY_DIR" -xf -
        ok "deploy files copied to $DEPLOY_DIR"
    fi
    [ -n "$tmp" ] && rm -rf "$tmp"
    return 0
}

prompt_value() {
    local key="$1" label="$2" default="${3:-}" answer
    if [ "$YES" = 1 ] || [ ! -t 0 ] || [ "$DRY_RUN" = 1 ]; then
        printf '%s' "$default"
        return 0
    fi
    printf '%s%s%s: ' "$label" "${default:+ [$default]}" "" >&3
    IFS= read -r answer || true
    printf '%s' "${answer:-$default}"
}

step_env() {
    local example="$DEPLOY_DIR/.env.production.example" key value existing generated=0 missing=() env_done
    [ -r "$example" ] || example="$SELF_DIR/.env.production.example"
    env_done="$(state_get step.env)"
    [ -r "$example" ] || fail "$EXIT_CONFIG" "$example is missing — run the layout step first"
    # A dry run works on a scratch copy only: the real file is never edited, and only the copy is removed.
    if [ "$DRY_RUN" = 1 ]; then
        local scratch
        scratch="$(mktemp)"
        if [ -f "$ENV_FILE" ]; then
            cp "$ENV_FILE" "$scratch"
        else
            plan "create $ENV_FILE from .env.production.example (0600) and generate every secret"
            cp "$example" "$scratch"
        fi
        ENV_FILE="$scratch"
    elif [ ! -f "$ENV_FILE" ]; then
        (umask 077 && cp "$example" "$ENV_FILE")
        info "created $ENV_FILE from the example"
    fi
    chmod 600 "$ENV_FILE" 2>/dev/null || true

    declare -A labels=([RAAYTI_ENV]="Environment (staging|production)" [RAAYTI_DOMAIN]="Domain (api./console./dashboard./<slug>.)"
        [RAAYTI_REGISTRY]="Image registry + namespace"
        [RAAYTI_TAG]="Image tag (git sha)")
    for key in "${PROMPT_KEYS[@]}"; do
        value="$(cfg "$key")"
        existing="$(env_get "$ENV_FILE" "$key")"
        # A value still equal to the template's (an earlier run stopped before finishing) is no answer.
        if [ -z "$env_done" ] && [ "$existing" = "$(env_get "$example" "$key")" ]; then existing=""; fi
        [ -n "$value" ] || value="$existing"
        [ -n "$value" ] || value="$(prompt_value "$key" "${labels[$key]}")"
        if [ -z "$value" ]; then missing+=("$key"); continue; fi
        [ "$value" = "$(env_get "$ENV_FILE" "$key")" ] || env_set "$ENV_FILE" "$key" "$value"
    done
    if [ "${#missing[@]}" -gt 0 ]; then
        fail "$EXIT_CONFIG" "missing required values: ${missing[*]} (flags --env/--domain/--registry/--tag or --config)"
    fi
    # The shop apex: explicit (flag / config) wins, then what .env already holds, else the platform apex.
    value="$(cfg RAAYTI_SHOP_DOMAIN)"
    [ -n "$value" ] || value="$(env_get "$ENV_FILE" RAAYTI_SHOP_DOMAIN)"
    [ -n "$value" ] || value="$(env_get "$ENV_FILE" RAAYTI_DOMAIN)"
    [ "$value" = "$(env_get "$ENV_FILE" RAAYTI_SHOP_DOMAIN)" ] || env_set "$ENV_FILE" RAAYTI_SHOP_DOMAIN "$value"
    load_env_vars
    case "$ENV_NAME" in staging | production) ;; *) fail "$EXIT_CONFIG" "RAAYTI_ENV must be staging or production, got '$ENV_NAME'" ;; esac
    local re='^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
    [[ "$DOMAIN" =~ $re ]] || fail "$EXIT_CONFIG" "RAAYTI_DOMAIN '$DOMAIN' is not a domain name"
    [[ "$SHOP_DOMAIN" =~ $re ]] || fail "$EXIT_CONFIG" "RAAYTI_SHOP_DOMAIN '$SHOP_DOMAIN' is not a domain name"
    if [ "$DOMAIN" != "$SHOP_DOMAIN" ]; then
        # Two apexes: neither may sit inside the other's host space.
        case "$SHOP_DOMAIN" in *".$DOMAIN") fail "$EXIT_CONFIG" "RAAYTI_SHOP_DOMAIN '$SHOP_DOMAIN' is under RAAYTI_DOMAIN: use the same apex (leave it unset) or a separate one" ;; esac
        case "$DOMAIN" in *".$SHOP_DOMAIN") fail "$EXIT_CONFIG" "RAAYTI_DOMAIN '$DOMAIN' is under RAAYTI_SHOP_DOMAIN: use the same apex or a separate one" ;; esac
    fi

    # Operator-given values for any other .env key (explicit intent wins, protected secrets excepted).
    for key in "${!CFG[@]}"; do
        [[ "$BOOT_KEYS" == *" $key "* ]] && continue
        [[ " ${PROMPT_KEYS[*]} " == *" $key "* ]] && continue
        [ "$key" = RAAYTI_SHOP_DOMAIN ] && continue
        grep -q "^$key=" "$example" || { [ "$key" = REGISTRY_PASSWORD ] || warn "ignoring unknown key $key (not in .env.production.example)"; continue; }
        existing="$(env_get "$ENV_FILE" "$key")"
        [ "$existing" = "${CFG[$key]}" ] && continue
        if [[ "$PROTECTED_KEYS" == *" $key "* ]] && [ -n "$existing" ]; then
            warn "$key is already set; not replacing it (rotate by hand: RUNBOOK.md §Secrets rotation)"
            continue
        fi
        env_set "$ENV_FILE" "$key" "${CFG[$key]}"
    done

    local mode
    mode="$(cfg CADDY_TLS_MODE)"
    if [ -z "$mode" ] && [ -z "$env_done" ] && [ "$(env_get "$ENV_FILE" CADDY_TLS_MODE)" = "$(env_get "$example" CADDY_TLS_MODE)" ]; then
        mode=http
    fi
    [ -n "$mode" ] && env_set "$ENV_FILE" CADDY_TLS_MODE "$mode"
    mode="$(env_get "$ENV_FILE" CADDY_TLS_MODE)"
    case "$mode" in
        http | files | internal) ;;
        dns)
            [ -n "$(env_get "$ENV_FILE" CADDY_DNS_PROVIDER)" ] && [ -n "$(env_get "$ENV_FILE" CADDY_DNS_API_TOKEN)" ] ||
                fail "$EXIT_CONFIG" "CADDY_TLS_MODE=dns needs CADDY_DNS_PROVIDER, CADDY_DNS_API_TOKEN and a CADDY_IMAGE built with that module (RUNBOOK.md §TLS)"
            ;;
        *) fail "$EXIT_CONFIG" "CADDY_TLS_MODE must be http, dns, files or internal (got '$mode')" ;;
    esac
    [ "$mode" = internal ] && [ "$ENV_NAME" = production ] && warn "CADDY_TLS_MODE=internal on production: browsers will reject the certificate"
    if [ "$mode" = files ] && [ ! -s "$DEPLOY_DIR/caddy/certs/fullchain.pem" ]; then
        next_action "TLS files mode: install fullchain.pem + privkey.pem into $DEPLOY_DIR/caddy/certs/ (RUNBOOK.md §TLS B), then docker compose restart caddy"
    fi

    _default() { [ -n "$(env_get "$ENV_FILE" "$1")" ] || env_set "$ENV_FILE" "$1" "$2"; }
    _default ACME_EMAIL "ops@$DOMAIN"
    if [ -z "$(env_get "$ENV_FILE" RAAYTI_PUBLIC_IP)" ]; then
        local pub
        pub="$(public_ip 2>/dev/null || true)"
        [ -n "$pub" ] || fail "$EXIT_CONFIG" "could not detect this server's public IPv4: set RAAYTI_PUBLIC_IP in $ENV_FILE"
        env_set "$ENV_FILE" RAAYTI_PUBLIC_IP "$pub"
    fi
    _default MAIL_FROM_ADDRESS "no-reply@$DOMAIN"
    configure_mail_env

    for key in "${SECRET_KEYS[@]}"; do
        if [ -z "$(env_get "$ENV_FILE" "$key")" ]; then
            if [ "$key" = APP_KEY ] || [ "${key%_SECRET}" != "$key" ] || [ "${key%_SALT}" != "$key" ]; then
                env_set "$ENV_FILE" "$key" "$(gen_secret 32)"
            else
                env_set "$ENV_FILE" "$key" "$(gen_secret 24)"
            fi
            generated=$((generated + 1))
        fi
    done
    for key in "${MCP_SECRET_KEYS[@]}"; do
        if [ -z "$(env_get "$ENV_FILE" "$key")" ]; then
            env_set "$ENV_FILE" "$key" "$(gen_b64url_secret)"
            generated=$((generated + 1))
        fi
    done

    # Media object storage.
    local os profiles
    os="$(cfg OBJECTSTORE auto)"
    if [ "$os" = auto ]; then
        if [ -n "$(env_get "$ENV_FILE" MEDIA_S3_BUCKET)" ] && [ -n "$(env_get "$ENV_FILE" MEDIA_S3_ACCESS_KEY_ID)" ] &&
            [ "$(env_get "$ENV_FILE" MEDIA_S3_ENDPOINT)" != "http://minio:9000" ]; then
            os=external
        elif [ "$(env_get "$ENV_FILE" MEDIA_S3_ENDPOINT)" = "http://minio:9000" ] || [ "$ENV_NAME" = staging ]; then
            os=minio
        else
            fail "$EXIT_CONFIG" "production needs external object storage: set MEDIA_S3_ENDPOINT/REGION/BUCKET/ACCESS_KEY_ID/SECRET_ACCESS_KEY/MEDIA_ORIGIN (RUNBOOK.md §Media object storage), or pass --objectstore minio to keep media on this server"
        fi
    fi
    profiles="$(env_get "$ENV_FILE" COMPOSE_PROFILES)"
    case "$os" in
        minio)
            env_set "$ENV_FILE" MEDIA_S3_ENDPOINT "http://minio:9000"
            env_set "$ENV_FILE" MEDIA_S3_REGION "us-east-1"
            _default MEDIA_S3_BUCKET raayti-media
            [ "$(env_get "$ENV_FILE" MEDIA_S3_ACCESS_KEY_ID)" ] || env_set "$ENV_FILE" MEDIA_S3_ACCESS_KEY_ID "raayti-media"
            if [ -z "$(env_get "$ENV_FILE" MEDIA_S3_SECRET_ACCESS_KEY)" ]; then
                env_set "$ENV_FILE" MEDIA_S3_SECRET_ACCESS_KEY "$(gen_secret 24)"
                generated=$((generated + 1))
            fi
            env_set "$ENV_FILE" MEDIA_S3_FORCE_PATH_STYLE true
            env_set "$ENV_FILE" MEDIA_ORIGIN "http://minio:9000"
            env_set "$ENV_FILE" MEDIA_PUBLIC_URL "https://media.$DOMAIN/$(env_get "$ENV_FILE" MEDIA_S3_BUCKET)"
            [[ ",$profiles," == *",objectstore,"* ]] || env_set "$ENV_FILE" COMPOSE_PROFILES "${profiles:+$profiles,}objectstore"
            info "media: on-box MinIO (profile objectstore), public at https://media.$DOMAIN"
            [ "$ENV_NAME" = production ] && warn "production media on this server's disk — move to ArvanCloud Object Storage before go-live"
            ;;
        external)
            _default MEDIA_PUBLIC_URL "https://media.$DOMAIN"
            for key in MEDIA_S3_ENDPOINT MEDIA_S3_REGION MEDIA_S3_BUCKET MEDIA_S3_ACCESS_KEY_ID MEDIA_S3_SECRET_ACCESS_KEY MEDIA_ORIGIN MEDIA_PUBLIC_URL; do
                [ -n "$(env_get "$ENV_FILE" "$key")" ] || missing+=("$key")
            done
            [ "${#missing[@]}" = 0 ] || fail "$EXIT_CONFIG" "external object storage needs: ${missing[*]}"
            info "media: external bucket $(env_get "$ENV_FILE" MEDIA_S3_BUCKET) at $(env_get "$ENV_FILE" MEDIA_S3_ENDPOINT)"
            ;;
        *) fail "$EXIT_CONFIG" "--objectstore must be auto, minio or external" ;;
    esac

    configure_search

    [ "$(env_get "$ENV_FILE" SMS_DRIVER)" = log ] &&
        next_action "SMS is the 'log' driver (nothing is delivered): set SMS_DRIVER/SMS_API_KEY/SMS_FROM/SMS_TEMPLATE_OTP before real shoppers (RUNBOOK.md §Environment file)"
    next_action "Payments: shops connect their PSP in the admin; set PAYMENT_WEBHOOK_SECRET_* only for gateways with signed callbacks"

    local user
    user="$(cfg DEPLOY_USER deploy)"
    if [ "$DRY_RUN" != 1 ] && id "$user" >/dev/null 2>&1 && ! is_on SKIP_DEPLOY_USER; then
        chown -R "$user:$user" "$DEPLOY_DIR"
    fi
    chmod 600 "$ENV_FILE"
    if [ "$DRY_RUN" = 1 ]; then
        plan "env file would hold $(grep -c '^[A-Z]' "$ENV_FILE") keys, $generated secrets generated"
        rm -f "$ENV_FILE"
        ENV_FILE="$DEPLOY_DIR/.env"
    else
        ok "$ENV_FILE (0600): $ENV_NAME, $DOMAIN / $SHOP_DOMAIN, TLS $mode, $generated secret(s) generated — values never printed"
    fi
    return 0
}

# Mail defaults (RUNBOOK.md §Email): the api sends through the on-box MTA (`mail:25`, STARTTLS with
# the MTA's certificate pinned) unless the operator configured an SMTP provider in SMTP_HOST. The
# placeholder older bootstrap runs wrote (smtp.not-configured.invalid) counts as "not configured".
configure_mail_env() {
    local host relay
    _default MAIL_HOSTNAME "mail.$DOMAIN"
    _default MAIL_DKIM_SELECTOR raayti
    host="$(env_get "$ENV_FILE" SMTP_HOST)"
    if [ -z "$host" ] || [ "$host" = smtp.not-configured.invalid ]; then
        env_set "$ENV_FILE" SMTP_HOST mail
        env_set "$ENV_FILE" SMTP_PORT 25
        host=mail
    fi
    relay="$(env_get "$ENV_FILE" MAIL_RELAYHOST)"
    if [ "$host" = mail ]; then
        [ "$(env_get "$ENV_FILE" SMTP_PORT)" = 25 ] || env_set "$ENV_FILE" SMTP_PORT 25
        [ -n "$(env_get "$ENV_FILE" SMTP_TLS_CA_FILE)" ] || env_set "$ENV_FILE" SMTP_TLS_CA_FILE /run/raayti/mail-tls/cert.pem
        info "mail: on-box MTA, helo $(env_get "$ENV_FILE" MAIL_HOSTNAME), from $(env_get "$ENV_FILE" MAIL_FROM_ADDRESS)${relay:+, relayed via $relay}"
    else
        info "mail: the api sends through $host (SMTP provider); the on-box MTA serves GlitchTip / Uptime Kuma"
    fi
    # Alpine packages for the MTA image come from the mirror the probe chose for apk.
    if [ -z "$(env_get "$ENV_FILE" MAIL_APK_MIRROR)" ] && [ -n "$(state_get probe.apk)" ]; then
        env_set "$ENV_FILE" MAIL_APK_MIRROR "$(state_get probe.apk)"
    fi
}

# Each retry re-reads the token from the file; a piped password would be spent by the first attempt.
registry_login() { timeout 60 docker login "$1" --username "$2" --password-stdin <"$3"; }

step_registry() {
    local reg host user pass=""
    reg="$(env_get "$ENV_FILE" RAAYTI_REGISTRY)"
    [ -n "$reg" ] || reg="$(cfg RAAYTI_REGISTRY)"
    host="${reg%%/*}"
    user="$(cfg REGISTRY_USERNAME)"
    if [ -n "$PASSWORD_FILE" ]; then
        [ -r "$PASSWORD_FILE" ] || fail "$EXIT_CONFIG" "registry password file $PASSWORD_FILE is not readable"
        pass="$(head -n1 "$PASSWORD_FILE")"
    else
        pass="$(cfg REGISTRY_PASSWORD "${REGISTRY_PASSWORD:-}")"
    fi
    redact_add "$pass"
    if [ "$DRY_RUN" = 1 ]; then plan "check https://$host/v2/${user:+ and docker login as $user}"; return 0; fi
    INSECURE_REGISTRIES="$(cfg INSECURE_REGISTRIES)"
    probe_reset
    local scheme=https
    _is_insecure_registry "$host" && scheme=http
    if ! probe_url raayti-registry "$scheme://$host/v2/" registry; then
        fail "$EXIT_REGISTRY" "registry $host is not reachable: $(_probe_note raayti-registry). From Iran GHCR/Docker Hub may be slow or blocked — use an in-country registry (RUNBOOK.md §Iran network notes)"
    fi
    ok "registry $host answers ($(_probe_ms raayti-registry) ms)"
    if [ -n "$user" ] && [ -n "$pass" ]; then
        local pass_file rc=0
        pass_file="$(mktemp)"
        chmod 600 "$pass_file"
        printf '%s' "$pass" >"$pass_file"
        x retry 3 5 registry_login "$host" "$user" "$pass_file" || rc=$?
        rm -f "$pass_file"
        [ "$rc" = 0 ] || fail "$EXIT_REGISTRY" "docker login to $host as $user failed (wrong token, or the token lacks read:packages)"
        ok "logged in to $host as $user (read-only token recommended)"
    else
        info "no registry credentials given — assuming a public registry or an existing docker login"
    fi
    return 0
}

# Everything the enabled profiles run except the PDF service: its image is large, comes from Docker Hub
# and is optional, so deploy.sh fetches it after the release is live, where a failure only warns.
step_pull() {
    if [ "$DRY_RUN" = 1 ]; then plan "docker compose pull (tag $TAG; the PDF service's image comes after the release)"; return 0; fi
    local prev_tag out services svcs=()
    services="$(docker compose --project-directory "$DEPLOY_DIR" -f "$DEPLOY_DIR/compose.yaml" config --services)" ||
        fail "$EXIT_CONFIG" "docker compose config failed: check $ENV_FILE and compose.yaml"
    mapfile -t svcs < <(grep -vx gotenberg <<<"$services")
    prev_tag="$(env_get "$ENV_FILE" RAAYTI_TAG)"
    env_set "$ENV_FILE" RAAYTI_TAG "$TAG"
    out="$(mktemp)"
    printf '%s $ docker compose pull --quiet, without gotenberg (timeout %ss, 3 attempts)\n' "$(ts)" "${PULL_TIMEOUT:-1200}"
    if ! retry 3 15 timeout "${PULL_TIMEOUT:-1200}" docker compose --project-directory "$DEPLOY_DIR" -f "$DEPLOY_DIR/compose.yaml" pull --quiet "${svcs[@]}" >"$out" 2>&1; then
        cat "$out"
        local why
        if grep -qiE 'manifest unknown|not found|manifest for .* not found' "$out"; then
            why="an image for tag $TAG is missing in $(env_get "$ENV_FILE" RAAYTI_REGISTRY) — did the Images workflow push it for this environment?"
        elif grep -qiE 'unauthorized|denied|authentication required' "$out"; then
            why="the registry refused the pull — pass --registry-user and --registry-password-file"
        elif grep -qiE 'timeout|i/o timeout|TLS handshake|connection reset|EOF' "$out"; then
            why="network stalled while pulling: $(grep -oiE '(Get|dial tcp|lookup) [^ ]+' "$out" | tail -1) — try --docker-hub-mirror / an in-country registry"
        else
            why="see the log"
        fi
        rm -f "$out"
        [ -n "$prev_tag" ] && env_set "$ENV_FILE" RAAYTI_TAG "$prev_tag"
        fail "$EXIT_REGISTRY" "docker compose pull failed: $why"
    fi
    cat "$out"
    rm -f "$out"
    ok "images pulled for $TAG"
    state_set pull.tag "$TAG"
}

profile_on() { [[ ",$(env_get "$ENV_FILE" COMPOSE_PROFILES)," == *",$1,"* ]]; }

# Storefront search (apps/api/AGENTS.md §Storefront search): the on-box Meilisearch of the `search`
# profile. auto = on for staging, off for production (production can opt in with --search on, or
# point MEILISEARCH_HOST at an external server). Off removes the profile and the api's host, so
# search falls back to Postgres; the meili_data volume is kept.
configure_search() {
    local mode profiles
    mode="$(cfg SEARCH auto)"
    if [ "$mode" = auto ]; then
        if [ "$ENV_NAME" = staging ]; then mode=on; else mode=keep; fi
    fi
    profiles="$(env_get "$ENV_FILE" COMPOSE_PROFILES)"
    case "$mode" in
        on)
            [[ ",$profiles," == *",search,"* ]] || env_set "$ENV_FILE" COMPOSE_PROFILES "${profiles:+$profiles,}search"
            env_set "$ENV_FILE" MEILISEARCH_HOST "http://meilisearch:7700"
            info "search: on-box Meilisearch (profile search)"
            ;;
        off)
            env_set "$ENV_FILE" COMPOSE_PROFILES "$(printf '%s' "$profiles" | tr ',' '\n' | grep -vx search | paste -sd, -)"
            [ "$(env_get "$ENV_FILE" MEILISEARCH_HOST)" = "http://meilisearch:7700" ] && env_set "$ENV_FILE" MEILISEARCH_HOST ""
            info "search: Postgres only (Meilisearch off)"
            ;;
        keep) ;;
        *) fail "$EXIT_CONFIG" "--search must be auto, on or off" ;;
    esac
}

step_datastores() {
    if [ "$DRY_RUN" = 1 ]; then plan "docker compose up -d --wait postgres redis cache-redis$(profile_on objectstore && echo " minio + minio-init")$(profile_on search && echo " meilisearch")"; return 0; fi
    local svcs=(postgres redis cache-redis)
    profile_on objectstore && svcs+=(minio)
    profile_on search && svcs+=(meilisearch)
    x compose up -d --wait --wait-timeout 180 "${svcs[@]}" || fail "$EXIT_DATABASE" "datastores did not become healthy (docker compose ps; logs below in diagnostics)"
    if profile_on objectstore; then
        x compose run --rm -T minio-init || fail "$EXIT_DATABASE" "creating the media bucket failed"
    fi
    ok "${svcs[*]} healthy"
}

step_roles() {
    if [ "$DRY_RUN" = 1 ]; then plan "docker compose run --rm ops node ace db:bootstrap-roles"; return 0; fi
    x compose run --rm -T ops node ace db:bootstrap-roles || fail "$EXIT_DATABASE" "db:bootstrap-roles failed"
    ok "roles raayti_app (NOBYPASSRLS) + raayti_admin (BYPASSRLS)"
}

step_migrate() {
    if [ "$DRY_RUN" = 1 ]; then plan "node ace migration:run --connection=postgres_admin --force"; return 0; fi
    x compose run --rm --no-deps -T api node ace migration:run --connection=postgres_admin --force || fail "$EXIT_DATABASE" "migrations failed"
    ok "schema migrated"
}

step_seed() {
    if [ "$DRY_RUN" = 1 ]; then plan "node ace db:seed:system"; return 0; fi
    x compose run --rm --no-deps -T api node ace db:seed:system || fail "$EXIT_DATABASE" "db:seed:system failed"
    ok "system reference data (currencies, plans, regions)"
}

psql_q() {
    compose exec -T postgres psql -U "$(env_get "$ENV_FILE" POSTGRES_USER)" -d "$(env_get "$ENV_FILE" POSTGRES_DB)" -Atc "$1"
}

# Runs an ace command whose output carries a one-time secret: the output never reaches the log or
# console unredacted. Prints the captured output (ANSI stripped) on stdout for the caller.
run_capturing() {
    local out rc=0
    printf '%s $ %s (output captured: contains a one-time secret)\n' "$(ts)" "$*" >&2
    out="$("$@" 2>&1)" || rc=$?
    printf '%s' "$out" | sed 's/\x1b\[[0-9;]*m//g'
    return "$rc"
}

save_credential() {
    local file="$CREDS_DIR/$1"
    shift
    install -d -m 700 "$CREDS_DIR"
    (umask 077 && printf '%s\n' "$@" >"$file")
    CRED_FILES+=("$file")
}

step_operator() {
    local email n out pw
    email="$(cfg OPERATOR_EMAIL "ops@$DOMAIN")"
    if [ "$DRY_RUN" = 1 ]; then plan "create console operator $email (password → $CREDS_DIR/console-operator.txt)"; return 0; fi
    n="$(psql_q "select count(*) from platform_users where deleted_at is null")" || fail "$EXIT_DATABASE" "could not query platform_users"
    if [ "${n:-0}" -gt 0 ]; then
        ok "a console operator already exists ($n) — not creating another"
        [ -f "$CREDS_DIR/console-operator.txt" ] && CRED_FILES+=("$CREDS_DIR/console-operator.txt")
        return 0
    fi
    out="$(run_capturing compose run --rm --no-deps -T api node ace platform:operator:create --email="$email" --name="Ops" --generate)" ||
        { printf '%s\n' "$out" | sed 's/Password (shown once.*/Password: ********/'; fail "$EXIT_DATABASE" "platform:operator:create failed"; }
    pw="$(printf '%s\n' "$out" | sed -n 's/.*Password (shown once, store it now): *//p' | tr -d '[:space:]')"
    [ -n "$pw" ] || { printf '%s\n' "$out"; fail "$EXIT_DATABASE" "operator created but no password found in the output"; }
    redact_add "$pw"
    printf '%s\n' "$out" | redact
    save_credential console-operator.txt "url: https://console.$DOMAIN" "email: $email" "password: $pw" "created: $(ts)"
    ok "console operator $email — password in $CREDS_DIR/console-operator.txt (root only; move it to the password manager)"
}

step_demo() {
    local slug n out pw
    slug="$(cfg DEMO_SHOP)"
    [ -n "$slug" ] || { [ "$ENV_NAME" = staging ] && slug=demo-shop; } || true
    [ "$slug" = none ] && slug=""
    if [ -z "$slug" ]; then info "no demo shop (production default; --demo-shop SLUG to add one)"; return 0; fi
    DEMO_SLUG="$slug"
    state_set demo.slug "$slug"
    if [ "$DRY_RUN" = 1 ]; then plan "provision demo shop '$slug' (owner password → $CREDS_DIR/demo-shop-owner.txt)"; return 0; fi
    n="$(psql_q "select count(*) from tenants where slug = '$slug' and deleted_at is null")" || fail "$EXIT_DATABASE" "could not query tenants"
    if [ "${n:-0}" -gt 0 ]; then
        ok "shop '$slug' exists"
        [ -f "$CREDS_DIR/demo-shop-owner.txt" ] && CRED_FILES+=("$CREDS_DIR/demo-shop-owner.txt")
        return 0
    fi
    out="$(run_capturing compose run --rm --no-deps -T api node ace tenant:create "$slug" --name="Demo shop" --owner-email="owner@$DOMAIN")" ||
        { printf '%s\n' "$out" | sed 's/password (shown once.*/password: ********/I'; fail "$EXIT_DATABASE" "tenant:create $slug failed"; }
    pw="$(printf '%s\n' "$out" | sed -n 's/.*Temporary owner password (shown once): *//p' | tr -d '[:space:]')"
    redact_add "$pw"
    printf '%s\n' "$out" | redact
    save_credential demo-shop-owner.txt "dashboard: https://dashboard.$DOMAIN/$slug" "shop: https://$slug.$SHOP_DOMAIN" "email: owner@$DOMAIN" "password: ${pw:-<not printed>}"
    ok "demo shop '$slug' — owner login in $CREDS_DIR/demo-shop-owner.txt"
}

# Staging's test shop Volta (`electro`): the Digikala-sourced demo shop the owner tests with
# (owner's call, 2026-12-07; staging only, the dev:demo-* guard refuses production without
# RAAYTI_ENV=staging + DEMO_CONTENT_ON_STAGING=true). Idempotent: it runs the import only when the
# shop is missing or a database reset gave it a new id; the fetched pages and photos stay on the
# raayti_demo_cache volume, so a re-seed reads the cache instead of crawling again.
VOLTA_SLUG=electro
volta_ace() {
    x compose run --rm --no-deps -T \
        -e DEMO_CONTENT_ON_STAGING=true -e DEMO_CACHE_DIR=/tmp/demo-cache -e DEMO_SHOP_OWNER_PASSWORD \
        -v raayti_demo_cache:/tmp api node ace "$@"
}

step_volta() {
    local id done_id dk pw="" creds="$CREDS_DIR/volta-owner.txt"
    if [ "$ENV_NAME" != staging ]; then info "not staging: no Volta (production never carries third-party demo content)"; return 0; fi
    if [ "$(cfg STAGING_VOLTA)" = none ]; then info "Volta skipped (--no-volta)"; return 0; fi
    if [ "$DRY_RUN" = 1 ]; then plan "seed Volta ($VOLTA_SLUG) if missing: dev:demo-shop + icons + shipping + merchandising + banners + notifications + posts + search:reindex"; return 0; fi
    id="$(psql_q "select id from tenants where slug = '$VOLTA_SLUG' and deleted_at is null")" || fail "$EXIT_DATABASE" "could not query tenants"
    done_id="$(state_get volta.tenant_id)"
    if [ -n "$id" ] && [ "$id" = "$done_id" ]; then
        dk="$(psql_q "select count(*) from products where tenant_id = $id and sku like 'DK-%' and deleted_at is null")" || dk=0
        if [ "${dk:-0}" -gt 0 ]; then
            ok "Volta is seeded ($dk products) — https://dashboard.$DOMAIN/$VOLTA_SLUG"
            volta_ace dev:demo-banners --slug="$VOLTA_SLUG" || warn "dev:demo-banners failed"
            volta_ace dev:demo-notifications --slug="$VOLTA_SLUG" || warn "dev:demo-notifications failed"
            volta_ace dev:demo-posts --slug="$VOLTA_SLUG" || warn "dev:demo-posts failed"
            volta_ace dev:demo-support --slug="$VOLTA_SLUG" || warn "dev:demo-support failed"
            [ -f "$creds" ] && CRED_FILES+=("$creds")
            return 0
        fi
    fi
    if [ -z "$id" ]; then
        pw="$(gen_secret 12)"
        redact_add "$pw"
        save_credential volta-owner.txt "dashboard: https://dashboard.$DOMAIN/$VOLTA_SLUG" "shop: https://$VOLTA_SLUG.$SHOP_DOMAIN" \
            "email: admin@$VOLTA_SLUG.raayti.dev" "password: $pw" "created: $(ts)"
    fi
    info "seeding Volta from the demo cache (first run crawls ~500 products: 10–20 minutes)"
    DEMO_SHOP_OWNER_PASSWORD="$pw" volta_ace dev:demo-shop --slug="$VOLTA_SLUG" || fail "$EXIT_DATABASE" "dev:demo-shop $VOLTA_SLUG failed (re-run: --only volta)"
    volta_ace dev:demo-shop-icons --slug="$VOLTA_SLUG" || warn "dev:demo-shop-icons failed"
    volta_ace dev:demo-shipping --slug="$VOLTA_SLUG" || warn "dev:demo-shipping failed"
    volta_ace dev:demo-merchandising --tenant="$VOLTA_SLUG" || warn "dev:demo-merchandising failed"
    volta_ace dev:demo-banners --slug="$VOLTA_SLUG" || warn "dev:demo-banners failed"
    volta_ace dev:demo-notifications --slug="$VOLTA_SLUG" || warn "dev:demo-notifications failed"
    volta_ace dev:demo-posts --slug="$VOLTA_SLUG" || warn "dev:demo-posts failed"
    volta_ace dev:demo-support --slug="$VOLTA_SLUG" || warn "dev:demo-support failed"
    x compose run --rm --no-deps -T api node ace search:reindex --tenant="$VOLTA_SLUG" || warn "search:reindex $VOLTA_SLUG failed"
    id="$(psql_q "select id from tenants where slug = '$VOLTA_SLUG' and deleted_at is null")"
    state_set volta.tenant_id "$id"
    ok "Volta seeded — owner login in $creds"
}

step_release() {
    local current
    current="$(cat "$DEPLOY_DIR/.release" 2>/dev/null || true)"
    if [ "$current" = "$TAG" ] && [[ " $FORCE_STEPS " != *" release "* ]]; then
        ok "release $TAG already deployed (--force-step release to redeploy)"
        search_build_once
        return 0
    fi
    if [ "$DRY_RUN" = 1 ]; then plan "./deploy.sh $TAG (migrate, start everything, health gate, record the release)"; return 0; fi
    x env RAAYTI_LOG_DIR="$RAAYTI_LOG_DIR" "$DEPLOY_DIR/deploy.sh" "$TAG" || fail "$EXIT_HEALTH" "deploy.sh $TAG failed — its own log: $RAAYTI_LOG_DIR/deploy-latest.log"
    ok "released $TAG (.release recorded for rollbacks)"
    search_build_once
}

# The first release with Meilisearch on builds every shop's indexes (a shop without a complete
# build searches Postgres and queues its own rebuild anyway; this just does it up front, once).
search_build_once() {
    profile_on search || return 0
    [ "$(state_get search.built)" = 1 ] && return 0
    if x compose run --rm --no-deps -T api node ace search:reindex; then
        state_set search.built 1
        ok "search indexes built for every shop"
    else
        warn "search:reindex failed — shops search Postgres until their indexes build (re-run: --only release --force-step release)"
    fi
}

mail_running() { [ -n "$(compose ps --status running -q mail 2>/dev/null)" ]; }

# The DKIM TXT value (public key only). The key itself stays on the mail_state volume.
mail_dkim_record() {
    if mail_running; then
        compose exec -T mail raayti-mail dkim-record 2>/dev/null
    else
        compose run --rm --no-deps -T mail init >/dev/null 2>&1 && compose run --rm --no-deps -T mail dkim-record 2>/dev/null
    fi
}

# Deliverability prerequisites of the on-box MTA (RUNBOOK.md §Email): outbound port 25, PTR +
# forward-confirmed A of MAIL_HOSTNAME, the DKIM key, and the SPF / DKIM / DMARC records, checked
# against public resolvers. Everything here is a warning with a next action, never a failure: the
# stack runs without mail, and the MTA queues and retries until the prerequisites are fixed.
step_mail() {
    if [ "$DRY_RUN" = 1 ]; then plan "probe outbound port 25, check PTR / A / SPF / DKIM / DMARC, write $RAAYTI_STATE_DIR/mail-dns.txt"; return 0; fi
    mail_settings "$ENV_FILE"
    local ip port25="skipped" dkim="" out="$RAAYTI_STATE_DIR/mail-dns.txt" row kind status type name want found unmet=0
    ip="$(public_ip)"
    if [ "$MAIL_SMTP_HOST" != mail ]; then
        info "the api sends through $MAIL_SMTP_HOST (SMTP provider): its records come from the provider; the checks below cover the on-box MTA (GlitchTip, Uptime Kuma)"
    fi
    say "  from $MAIL_FROM   helo $MAIL_HOST   dkim selector $MAIL_SELECTOR   ${MAIL_RELAY:+relay $MAIL_RELAY}${MAIL_RELAY:-direct delivery}   public ip ${ip:-unknown}"

    export_probe_inputs
    probe_reset
    if [ -n "$MAIL_RELAY" ]; then
        local rhost rport
        rhost="$(_mail_relay_name)"
        rport="${MAIL_RELAY##*:}"
        [[ "$rport" =~ ^[0-9]+$ ]] || rport=25
        if probe_smtp mail-relay "$rhost" "$rport"; then port25=ok; ok "relay $rhost:$rport answers"; else
            port25=blocked
            warn "the relay $rhost:$rport does not answer: $(_probe_note mail-relay)"
            next_action "Mail: the relay host $MAIL_RELAY is unreachable from this server — check MAIL_RELAYHOST (host and port) with the provider"
        fi
    elif probe_smtp_hosts; then
        port25=ok
        ok "outbound port 25 is open (an MX answered with its greeting)"
    else
        port25=blocked
        while IFS= read -r row; do info "$row"; done < <(probe_print_table)
        warn "outbound port 25 is blocked: this server cannot hand mail to Gmail / Outlook directly; the MTA queues and retries for 2 days"
        next_action "Mail: outbound TCP 25 is blocked by the host. Ask the provider (ticket) to open outbound port 25 for this server, or set MAIL_RELAYHOST=[smtp.provider]:587 + MAIL_RELAYHOST_USERNAME/PASSWORD to send through an SMTP provider (RUNBOOK.md §Email)"
    fi

    dkim="$(mail_dkim_record || true)"
    if [[ "$dkim" == v=DKIM1* ]]; then ok "DKIM key ready (selector $MAIL_SELECTOR, 2048-bit; the private key stays on the mail_state volume)"; else
        dkim=""
        warn "could not read the DKIM key from the mail service (docker compose logs mail)"
        next_action "Mail: the mail service is not running — docker compose logs mail; then bootstrap.sh --only mail"
    fi

    if ! command -v dig >/dev/null; then
        warn "dig is missing (bind9-dnsutils): DNS records not verified"
    elif [ -z "$ip" ]; then
        warn "public IP unknown: DNS records not verified"
    else
        mail_check_records "$ip" "$dkim"
        while IFS= read -r row; do info "$row"; done < <(mail_check_print)
        for row in "${MAIL_CHECK_ROWS[@]}"; do
            IFS=$'\t' read -r kind status type name want found <<<"$row"
            [ "$status" = ok ] && continue
            unmet=$((unmet + 1))
            case "$kind" in
                ptr)

                    next_action "Mail PTR: reverse DNS of $ip is '${found:-none}', must be $MAIL_HOST. Set it in your host's panel (server → network → IP → reverse DNS / rDNS), or ask the host by ticket. Receivers (Gmail, Outlook) reject or spam mail from an IP without matching rDNS"
                    ;;
                a) next_action "Mail DNS: A record $MAIL_HOST → $ip (${status}${found:+, found $found}); the PTR must point at this name and this name back at the IP" ;;
                *) next_action "Mail DNS: $type $name = \"$want\" (${status}${found:+, found: $found})" ;;
            esac
        done
        [ "$unmet" = 0 ] && ok "PTR, A, SPF, DKIM and DMARC all match"
    fi

    {
        echo "# Mail DNS records for the on-box MTA — $(ts). RUNBOOK.md §Email."
        echo "# Create them at the DNS host of $MAIL_DOMAIN; the PTR at the server host (panel → server → network → IP → rDNS)."
        echo "# DMARC starts at p=quarantine: move to p=reject after a few weeks of clean reports."
        echo "# SPF: ONE v=spf1 record per name. The value below already merges what $MAIL_DOMAIN publishes now"
        echo "# (e.g. the company mailbox provider on the shared apex): replace that record, never add a second."
        mail_records "${ip:-<server ip>}" "$dkim" | awk -F'\t' '{printf "%-5s %-45s %s\n", $2, $3, $4}'
    } | (umask 077 && mkdir -p "$RAAYTI_STATE_DIR" && cat >"$out")
    info "records to create: $out"
    [ "$unmet" = 0 ] || next_action "Mail DNS: the full list of records is in $out (bootstrap.sh --only mail re-checks them)"

    MAIL_JSON="{\"from\":$(json_str "$MAIL_FROM"),\"helo\":$(json_str "$MAIL_HOST"),\"selector\":$(json_str "$MAIL_SELECTOR"),\"relay\":$(json_str "$MAIL_RELAY")"
    MAIL_JSON+=",\"api_smtp_host\":$(json_str "$MAIL_SMTP_HOST"),\"public_ip\":$(json_str "$ip"),\"port25\":$(json_str "$port25")"
    MAIL_JSON+=",\"records_file\":$(json_str "$out"),\"records\":$(mail_check_json)}"
    state_set mail.port25 "$port25"
    state_set mail.records_missing "$unmet"
    return 0
}

# Explains a failed certificate from Caddy's own log lines.
explain_tls_failure() {
    local logs
    logs="$(compose logs --no-color --since 30m caddy 2>&1 | grep -iE 'acme|obtain|certificate|challenge|error' | tail -40 || true)"
    printf '%s\n' "$logs"
    if grep -qiE 'Timeout after connect|urn:ietf:params:acme:error:connection' <<<"$logs"; then
        err "Let's Encrypt reached this server's IP but the HTTP fetch stalled ('Timeout after connect')."
        say "  That is inbound filtering of foreign traffic, seen on some Iranian hosts — not a server problem."
        say "  Options (RUNBOOK.md §TLS): A) DNS-01 through the zone's DNS API (raayti.com: CADDY_DNS_MODULE=github.com/caddy-dns/cloudflare,"
        say "  CADDY_TLS_MODE=dns, CADDY_DNS_PROVIDER=cloudflare); B) ArvanCloud CDN in front (it terminates TLS; raise its"
        say "  upload body limit) with CADDY_TLS_MODE=files + an origin certificate; C) upload a certificate (files mode)."
    elif grep -qiE 'NXDOMAIN|no valid A records|DNS problem|could not resolve' <<<"$logs"; then
        err "The CA could not resolve the hostnames — create the DNS records first (see 'DNS records' below)."
    elif grep -qiE 'rateLimited|too many certificates' <<<"$logs"; then
        err "Let's Encrypt rate limit hit — wait, or set CADDY_ACME_CA to the staging CA while testing."
    elif grep -qiE 'acme-v02|directory|dial tcp|context deadline exceeded' <<<"$logs"; then
        err "Caddy could not reach the ACME CA from here — set CADDY_ACME_CA to a reachable CA (ZeroSSL) or use files mode."
    else
        err "No certificate yet; Caddy's log lines are in $LOG_FILE."
    fi
}

step_tls() {
    local mode ip host addrs mismatch=0
    mode="$(env_get "$ENV_FILE" CADDY_TLS_MODE)"
    [ -n "$mode" ] || mode="$(cfg CADDY_TLS_MODE http)"
    if [ "$DRY_RUN" = 1 ]; then plan "verify a trusted certificate for api.$DOMAIN (mode $mode)"; return 0; fi
    ip="$(public_ip)"
    info "public IP: ${ip:-unknown}"
    for host in "api.$DOMAIN" "console.$DOMAIN" "dashboard.$DOMAIN" "mcp.$DOMAIN" "$DOMAIN" "${DEMO_SLUG:-demo-shop}.$SHOP_DOMAIN"; do
        addrs="$(getent ahostsv4 "$host" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ')" || true
        printf '%s dns %s → %s (public ip %s)\n' "$(ts)" "$host" "${addrs:-unresolved}" "${ip:-?}"
        if [ -z "$addrs" ]; then
            warn "$host does not resolve"
            mismatch=1
        elif [ -n "$ip" ] && [[ " $addrs" != *" $ip "* ]]; then
            warn "$host → $addrs, but this server is $ip"
            mismatch=1
        fi
    done
    [ $mismatch = 1 ] && next_action "Some hostnames do not resolve to this server yet: create the DNS records from the summary (a bare IP or nip.io/sslip.io name cannot get a public certificate)"
    if [ "$mode" = internal ]; then
        warn "TLS mode internal: Caddy's own CA — browsers will warn (staging/rehearsal only)"
        return 0
    fi
    local wait i code
    wait="$(cfg TLS_WAIT 180)"
    info "waiting up to ${wait}s for a trusted certificate on api.$DOMAIN"
    for i in $(seq 1 $((wait / 10 + 1))); do
        code="$(edge_get "api.$DOMAIN" /health/live)"
        [ "$code" = 200 ] && { ok "trusted certificate on api.$DOMAIN"; return 0; }
        sleep 10
    done
    explain_tls_failure
    fail "$EXIT_TLS" "no trusted certificate for api.$DOMAIN after ${wait}s (the stack is up; fix TLS then: bootstrap.sh --only tls)"
}

# The A records this server needs, comma-separated. One apex: the apex, www, api, console,
# dashboard, mcp and the wildcard *.<d> (every shop). Two apexes: the platform set plus the shop
# apex, its www and its wildcard.
dns_records() {
    local list="$DOMAIN, www.$DOMAIN, api.$DOMAIN, console.$DOMAIN, dashboard.$DOMAIN, mcp.$DOMAIN"
    if [ "$SHOP_DOMAIN" = "$DOMAIN" ]; then
        list+=", *.$DOMAIN"
    else
        list+=", $SHOP_DOMAIN, www.$SHOP_DOMAIN, *.$SHOP_DOMAIN"
    fi
    if profile_on objectstore; then list+=", media.$DOMAIN"; fi
    printf '%s' "$list"
}

# Backups are part of a finished server, not a follow-up: the step refuses to pass without encryption
# and an off-box target (BACKUP_ALLOW_UNSAFE=1 is the explicit, logged escape for rehearsal hosts),
# installs the nightly cron + logrotate, and runs the first backup when none has succeeded yet.
step_backups() {
    local dir age gpg rclone_remote rsync_target media_remote
    dir="$(env_get "$ENV_FILE" BACKUP_DIR)"
    dir="${dir:-/var/backups/raayti}"
    age="$(env_get "$ENV_FILE" BACKUP_AGE_RECIPIENT)"
    gpg="$(env_get "$ENV_FILE" BACKUP_GPG_RECIPIENT)"
    rclone_remote="$(env_get "$ENV_FILE" BACKUP_RCLONE_REMOTE)"
    rsync_target="$(env_get "$ENV_FILE" BACKUP_RSYNC_TARGET)"
    media_remote="$(env_get "$ENV_FILE" BACKUP_MEDIA_REMOTE)"
    if [ "$(env_get "$ENV_FILE" BACKUP_ALLOW_UNSAFE)" = 1 ]; then
        warn "BACKUP_ALLOW_UNSAFE=1: backups may be unencrypted and on this server only (rehearsal hosts only)"
    else
        [ -n "$age$gpg" ] || fail "$EXIT_BACKUP" "no backup encryption: set BACKUP_AGE_RECIPIENT (age1… public key; keep the private key off this server) in the config, then bootstrap.sh --only backups"
        [ -n "$rclone_remote$rsync_target" ] || fail "$EXIT_BACKUP" "no off-box backup target: set BACKUP_RCLONE_REMOTE (rclone remote:bucket/path in /root/.config/rclone/rclone.conf) or BACKUP_RSYNC_TARGET, then bootstrap.sh --only backups"
        [ -n "$media_remote" ] || warn "BACKUP_MEDIA_REMOTE is empty: product images in the media bucket are not backed up"
    fi
    if [ -n "$rclone_remote$media_remote" ] && [ "$DRY_RUN" != 1 ]; then
        local remote
        for remote in $rclone_remote $media_remote; do
            rclone lsf --max-depth 1 "${remote%%/*}" >/dev/null 2>&1 ||
                fail "$EXIT_BACKUP" "rclone cannot reach ${remote%%/*} (check /root/.config/rclone/rclone.conf and the bucket)"
        done
    fi
    write_file /etc/cron.d/raayti-backup 0644 <<EOF || info "cron already installed"
# Written by raayti bootstrap.sh: nightly backup at 02:15 Asia/Tehran (22:45 UTC).
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
45 22 * * * root $DEPLOY_DIR/backup/backup.sh >>/var/log/raayti-backup.log 2>&1
EOF
    write_file /etc/logrotate.d/raayti-backup 0644 <<'EOF' || true
/var/log/raayti-backup.log {
    weekly
    rotate 8
    compress
    missingok
    notifempty
}
EOF
    if [ "$DRY_RUN" = 1 ]; then plan "run $DEPLOY_DIR/backup/backup.sh once when $dir/status/last-success.json is missing"; return 0; fi
    if [ -f "$dir/status/last-success.json" ] && [ -z "$ONLY_STEPS" ]; then
        ok "last backup $(jq -r .finished_at "$dir/status/last-success.json" 2>/dev/null)"
        return 0
    fi
    info "running the first backup (log: /var/log/raayti-backup.log)"
    ENV_FILE="$ENV_FILE" "$DEPLOY_DIR/backup/backup.sh" >>/var/log/raayti-backup.log 2>&1 ||
        fail "$EXIT_BACKUP" "the backup failed: tail /var/log/raayti-backup.log"
    ok "backup done: $(jq -r '"encrypted=" + (.encrypted|tostring) + " offbox=" + (.offbox|tostring) + " media=" + ((.media // false)|tostring)' "$dir/status/last-success.json")"
}

step_verify() {
    if [ "$DRY_RUN" = 1 ]; then plan "health gate: containers, api, console, admin (and its old-host 308), demo shop and MCP metadata through Caddy"; return 0; fi
    local k bad=0 code slug
    k="$(tls_insecure_flag)"
    slug="${DEMO_SLUG:-}"
    local exited
    # The MTA is not part of the gate: a stack without mail still serves shops (the mail step warns).
    exited="$(compose ps -a --format '{{.Service}} {{.State}}' | awk '$1 != "minio-init" && $1 != "mail" && $2 != "running" {print $1 "(" $2 ")"}' | tr '\n' ' ')"
    if [ -n "$exited" ]; then err "not running: $exited"; bad=1; else ok "all services running"; fi
    mail_running || warn "the mail service is not running (docker compose logs mail) — mail is queued nowhere until it is"
    _check() {
        local label="$1" host="$2" path="$3" want="$4"
        code="$(edge_get "$host" "$path" "$k")"
        if [[ "$code" =~ ^($want)$ ]]; then ok "$label https://$host$path → $code"; else err "$label https://$host$path → $code (want $want)"; bad=1; fi
        URLS+=("https://$host$path")
    }
    _check api "api.$DOMAIN" /health/live 200
    _check console "console.$DOMAIN" /api/health 200
    _check "console login" "console.$DOMAIN" / "200|30[0-9]"
    _check dashboard "dashboard.$DOMAIN" / "200|30[0-9]"
    if [ -n "$slug" ]; then
        _check "shop dashboard" "dashboard.$DOMAIN" "/$slug/" "200|30[0-9]"
        _check shop "$slug.$SHOP_DOMAIN" / 200
    fi
    # The MCP server's protected resource metadata, answered by apps/mcp (a 200 from the storefront's
    # soft 404 would mean mcp.<d> fell through to the shop wildcard). Only when its container runs:
    # deploy.sh removes it for a release without a raayti-mcp image.
    if [ -n "$(compose ps --status running -q mcp 2>/dev/null)" ]; then
        _check "mcp metadata" "mcp.$DOMAIN" /.well-known/oauth-protected-resource/mcp 200
    else
        warn "the MCP server is not running (no raayti-mcp image for this release?) — mcp.$DOMAIN answers 502"
    fi
    [ "$bad" = 0 ] || fail "$EXIT_HEALTH" "health gate failed (docker compose ps; docker compose logs <service>)"
    return 0
}

# ------------------------------------------------------------------------------ driver

should_run() {
    local s="$1"
    if [ -n "$ONLY_STEPS" ]; then [[ " $ONLY_STEPS " == *" $s "* ]]; return; fi
    if [ -n "$FROM_STEP" ]; then
        local seen=0 st
        for st in "${STEPS[@]}"; do
            [ "$st" = "$FROM_STEP" ] && seen=1
            [ "$st" = "$s" ] && { [ $seen = 1 ]; return; }
        done
    fi
    return 0
}

run_steps() {
    local i=0 n=${#STEPS[@]} s done_at
    for s in "${STEPS[@]}"; do
        i=$((i + 1))
        should_run "$s" || continue
        CUR_STEP="$s"
        STEP_START=$(date +%s)
        header "[$i/$n] ${STEP_TITLE[$s]}"
        printf '%s ---- step %s start\n' "$(ts)" "$s"
        done_at="$(state_get "step.$s")"
        if [ -n "$done_at" ] && [[ "$ALWAYS_STEPS" != *" $s "* ]] && [[ " $FORCE_STEPS " != *" $s "* ]] && [ -z "$ONLY_STEPS" ]; then
            ok "done at ${done_at%% *} — skipped (--force-step $s to redo)"
            record_step "$s" skipped 0 "done at $done_at"
            continue
        fi
        "step_$s"
        if [ "$DRY_RUN" = 1 ]; then record_step "$s" planned 0; else
            record_step "$s" ok 0
            state_set "step.$s" "$(ts) $(($(date +%s) - STEP_START))s"
        fi
        info "($(($(date +%s) - STEP_START))s)"
    done
    CUR_STEP=""
}

print_summary() {
    local ip
    ip="$(public_ip 2>/dev/null || true)"
    header "Summary"
    say "  environment  $ENV_NAME   tag $TAG   TLS $(env_get "$ENV_FILE" CADDY_TLS_MODE)"
    say "  console      https://console.$DOMAIN"
    say "  api          https://api.$DOMAIN/health/live"
    say "  dashboard    https://dashboard.$DOMAIN/<slug>${DEMO_SLUG:+   (demo: https://dashboard.$DOMAIN/$DEMO_SLUG)}"
    say "  storefront   https://<slug>.$SHOP_DOMAIN${DEMO_SLUG:+   (demo: https://$DEMO_SLUG.$SHOP_DOMAIN)}"
    say "  mcp          https://mcp.$DOMAIN/mcp   (AI apps; MCP_ENABLED=$(env_get "$ENV_FILE" MCP_ENABLED))"
    URLS+=("https://console.$DOMAIN" "https://api.$DOMAIN" "https://dashboard.$DOMAIN")
    [ -n "${DEMO_SLUG:-}" ] && URLS+=("https://dashboard.$DOMAIN/$DEMO_SLUG" "https://$DEMO_SLUG.$SHOP_DOMAIN")
    say "  credentials  ${CRED_FILES[*]:-none created this run (see $CREDS_DIR)}"
    say "  env file     $ENV_FILE (0600)"
    say "  log          $LOG_FILE"
    say "  summary      $RAAYTI_LOG_DIR/latest.json"
    local dns
    dns="$(dns_records)"
    say "  DNS records (A → ${ip:-<server ip>}): $dns"
    next_action "DNS: A records → ${ip:-<server ip>} for $dns (RUNBOOK.md §DNS)"
    say "  mail         from $(env_get "$ENV_FILE" MAIL_FROM_ADDRESS) via $(env_get "$ENV_FILE" SMTP_HOST); records in $RAAYTI_STATE_DIR/mail-dns.txt; test: bootstrap.sh mail-test --to <you>"
    if [ -f "$(env_get "$ENV_FILE" BACKUP_DIR)/status/last-success.json" ]; then
        say "  backups      nightly 22:45 UTC; last: $(jq -r '.finished_at + "  encrypted=" + (.encrypted|tostring) + " offbox=" + (.offbox|tostring) + " media=" + ((.media // false)|tostring)' "$(env_get "$ENV_FILE" BACKUP_DIR)/status/last-success.json" 2>/dev/null)"
    else
        next_action "Backups: no successful backup yet: bootstrap.sh --only backups (RUNBOOK.md §Backups and restore)"
    fi
    next_action "If ArvanCloud CDN goes in front: raise its upload body-size limit (imports/media up to 25 MB) and set CADDY_TRUSTED_PROXIES"
    local a
    for a in "${NEXT_ACTIONS[@]}"; do say "  next: $a"; done
}

cmd_run() {
    log_open bootstrap quiet
    [ "$VERBOSE" = 1 ] && { BASH_XTRACEFD=1; set -x; }
    local lock=/run/raayti-bootstrap.lock
    [ -w /run ] || lock="${TMPDIR:-/tmp}/raayti-bootstrap.lock"
    exec 9>"$lock"
    flock -n 9 || fail "$EXIT_PREFLIGHT" "another bootstrap.sh is running"
    load_env_vars
    header "Raayti bootstrap — $([ "$DRY_RUN" = 1 ] && echo "PLAN (dry run, nothing changes)" || echo run) — log: $LOG_FILE"
    run_steps
    # The deploy user runs ./deploy.sh over ssh later: it must own the files root just wrote.
    if [ "$DRY_RUN" != 1 ] && [ -d "$DEPLOY_DIR" ] && id "$(cfg DEPLOY_USER deploy)" >/dev/null 2>&1; then
        chown -R "$(cfg DEPLOY_USER deploy):$(cfg DEPLOY_USER deploy)" "$DEPLOY_DIR"
    fi
    load_env_vars
    if [ -z "$ONLY_STEPS" ] && [ "$DRY_RUN" != 1 ] && [ -n "$DOMAIN" ]; then
        print_summary
    fi
    [ "$DRY_RUN" = 1 ] && say "plan only — nothing was changed"
    ok "bootstrap finished"
    write_summary
}

cmd_probe() {
    LOG_FILE="" LOG_MODE=tee
    [ -n "$CONFIG_FILE" ] || true
    load_env_vars
    export_probe_inputs
    command -v curl >/dev/null || { echo "probe needs curl (apt-get install -y curl ca-certificates)" >&2; exit "$EXIT_PREFLIGHT"; }
    probe_run
    local ip critical=0
    ip="$(public_ip)"
    if [ "$JSON" = 1 ]; then
        printf '{"public_ip":%s,"mirrors_mode":%s,"decisions":{"ubuntu_apt":%s,"docker_apt":%s,"docker_hub":%s},"rows":%s}\n' \
            "$(json_str "$ip")" "$(json_str "$MIRRORS")" "$(json_str "$PICK_UBUNTU_MIRROR")" "$(json_str "$PICK_DOCKER_APT")" \
            "$(json_str "$PICK_HUB_MIRRORS")" "$(probe_json)"
    else
        probe_print_table
        echo
        echo "public ip: ${ip:-unknown}"
        echo "decisions (mirrors=$MIRRORS): ubuntu apt → ${PICK_UBUNTU_MIRROR:-upstream}; docker apt → $PICK_DOCKER_APT; docker hub → ${PICK_HUB_MIRRORS:-upstream}; alpine → ${PICK_APK_MIRROR:-upstream}"
    fi
    local t
    t="$(probe_print_table)"
    awk '$1 ~ /^ubuntu-/ && $2 == "ok"' <<<"$t" | grep -q . || critical=1
    awk '$1 ~ /^dockerhub-(upstream|mirror)$/ && $2 == "ok"' <<<"$t" | grep -q . || critical=1
    awk '$1 == "raayti-registry" && $2 == "fail"' <<<"$t" | grep -q . && critical=1
    [ $critical = 0 ] || exit "$EXIT_NETWORK"
}

cmd_diagnose() {
    load_env_vars
    export_probe_inputs >/dev/null 2>&1 || true
    local report
    report="$(diag_report "$DEPLOY_DIR")"
    if [ "$JSON" = 1 ]; then
        printf '{"generated":%s,"host":%s,"probe":%s,"report":%s}\n' "$(json_str "$(ts)")" "$(json_str "$(hostname)")" "$(probe_json)" "$(json_str "$report")"
    else
        printf '%s\n' "$report"
    fi
}

cmd_status() {
    load_env_vars
    echo "deploy dir: $DEPLOY_DIR"
    echo "release:    $(cat "$DEPLOY_DIR/.release" 2>/dev/null || echo none)   previous: $(cat "$DEPLOY_DIR/.release.previous" 2>/dev/null || echo none)"
    echo "env:        ${ENV_NAME:-?}  ${DOMAIN:-?} / ${SHOP_DOMAIN:-?}  TLS $(env_get "$ENV_FILE" CADDY_TLS_MODE)"
    if command -v docker >/dev/null && [ -f "$DEPLOY_DIR/compose.yaml" ] && [ -r "$ENV_FILE" ]; then
        compose ps -a --format 'table {{.Service}}\t{{.State}}\t{{.Status}}' 2>&1 || true
        local k
        k="$(tls_insecure_flag)"
        echo "api health:     $(edge_get "api.$DOMAIN" /health/live "$k")"
        echo "console health: $(edge_get "console.$DOMAIN" /api/health "$k")"
    fi
    if [ -r "$RAAYTI_LOG_DIR/latest.json" ]; then
        echo "last bootstrap: $(grep -o '"status":"[a-z]*","exit_code":[0-9]*' "$RAAYTI_LOG_DIR/latest.json" | head -1)  ($RAAYTI_LOG_DIR/latest.json)"
    fi
    if [ "$JSON" = 1 ] && [ -r "$RAAYTI_LOG_DIR/latest.json" ]; then cat "$RAAYTI_LOG_DIR/latest.json"; fi
}

cmd_list_steps() {
    local i=0 s
    for s in "${STEPS[@]}"; do
        i=$((i + 1))
        printf '%2d  %-11s %-58s %s\n' "$i" "$s" "${STEP_TITLE[$s]}" "$(state_get "step.$s" | sed 's/^/done /')"
    done
}

# mail-test: one message through the real path, followed through the MTA's log by its Message-ID.
# Default path = the api's own mailer (node ace mail:test inside the api container: the same
# transport, TLS pin and sender as every notification); --direct injects into the MTA instead.
cmd_mail_test() {
    load_env_vars
    [ -n "$MAIL_TEST_TO" ] || die_usage "mail-test needs --to <address>"
    [[ "$MAIL_TEST_TO" =~ ^[^[:space:]@\<\>]+@[^[:space:]@\<\>]+\.[^[:space:]@\<\>]+$ ]] || die_usage "--to '$MAIL_TEST_TO' is not an address"
    [[ "$MAIL_TEST_WAIT" =~ ^[0-9]+$ ]] || die_usage "--wait wants seconds"
    [ -r "$ENV_FILE" ] || { echo "mail-test: $ENV_FILE is missing (run bootstrap first)" >&2; exit "$EXIT_CONFIG"; }
    mail_settings "$ENV_FILE"
    local since path out msgid="" smtp="" status
    since="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    if ! mail_running; then
        echo "mail-test: the mail service is not running (docker compose logs mail)" >&2
        if [ "$MAIL_SMTP_HOST" = mail ] || [ "$MAIL_TEST_DIRECT" = 1 ]; then exit "$EXIT_MAIL"; fi
    fi
    if [ "$MAIL_TEST_DIRECT" = 1 ]; then
        path=mta
        out="$(compose exec -T mail raayti-mail send-test "$MAIL_TEST_TO" 2>&1)" || { printf '%s\n' "$out" >&2; exit "$EXIT_MAIL"; }
    else
        path=api
        out="$(compose exec -T api node ace mail:test --to="$MAIL_TEST_TO" 2>&1 | sed 's/\x1b\[[0-9;]*m//g')" || {
            printf '%s\n' "$out" | redact >&2
            echo "mail-test: the api could not hand the message to $MAIL_SMTP_HOST (above); try --direct to test the MTA alone" >&2
            exit "$EXIT_MAIL"
        }
        smtp="$(printf '%s\n' "$out" | sed -n 's/^.*smtp_response=//p' | head -1)"
    fi
    msgid="$(printf '%s\n' "$out" | sed -n 's/^.*message_id=//p' | head -1)"
    printf '%s\n' "$out" | redact >&2
    if [ "$path" = api ] && [ "$MAIL_SMTP_HOST" != mail ]; then
        status=accepted-by-provider
        MAIL_OUTCOME_QUEUE_ID="" MAIL_OUTCOME_RELAY="$MAIL_SMTP_HOST" MAIL_OUTCOME_DSN="" MAIL_OUTCOME_REASON="$smtp" MAIL_OUTCOME_LINES=""
    else
        echo "following $msgid through the MTA log (up to ${MAIL_TEST_WAIT}s)…" >&2
        mail_outcome compose "$msgid" "$MAIL_TEST_WAIT" "$since"
        status="$MAIL_OUTCOME_STATUS"
    fi
    if [ "$JSON" = 1 ]; then
        printf '{"to":%s,"from":%s,"path":%s,"message_id":%s,"smtp_response":%s,"queue_id":%s,"status":%s,"relay":%s,"dsn":%s,"reason":%s,"log":%s}\n' \
            "$(json_str "$MAIL_TEST_TO")" "$(json_str "$MAIL_FROM")" "$(json_str "$path")" "$(json_str "$msgid")" "$(json_str "$smtp")" \
            "$(json_str "$MAIL_OUTCOME_QUEUE_ID")" "$(json_str "$status")" "$(json_str "$MAIL_OUTCOME_RELAY")" "$(json_str "$MAIL_OUTCOME_DSN")" \
            "$(json_str "$MAIL_OUTCOME_REASON")" "$(json_str "$MAIL_OUTCOME_LINES")"
    else
        echo "to:       $MAIL_TEST_TO (from $MAIL_FROM, via $path)"
        echo "status:   $status${MAIL_OUTCOME_DSN:+ (dsn $MAIL_OUTCOME_DSN)}"
        echo "queue id: ${MAIL_OUTCOME_QUEUE_ID:--}   relay: ${MAIL_OUTCOME_RELAY:--}"
        echo "reason:   ${MAIL_OUTCOME_REASON:--}"
        [ -n "$MAIL_OUTCOME_LINES" ] && printf '%s\n' "$MAIL_OUTCOME_LINES" | sed 's/^/  log: /'
    fi
    case "$status" in
        sent | accepted-by-provider) [ "$status" = sent ] && echo "the recipient's server accepted it — now check the inbox AND the spam folder; in Gmail: ⋮ → Show original → SPF / DKIM / DMARC: PASS" >&2; exit 0 ;;
        deferred) echo "deferred: the MTA keeps retrying for 2 days; the reason above names the cause (RUNBOOK.md §Email)" >&2 ;;
        bounced) echo "bounced: the recipient's server refused it; the reason above says why" >&2 ;;
        queued) echo "still queued after ${MAIL_TEST_WAIT}s with no delivery attempt logged (bootstrap.sh diagnose shows the queue)" >&2 ;;
        *) echo "the message never reached the MTA log (wrong Message-ID or the MTA restarted)" >&2 ;;
    esac
    exit "$EXIT_MAIL"
}

main() {
    parse_args "$@"
    load_config
    DEPLOY_DIR="$(cfg DEPLOY_DIR /srv/raayti/deploy)"
    ENV_FILE="$DEPLOY_DIR/.env"
    ENV_FILE_FOR_REDACT="$ENV_FILE"
    case "$COMMAND" in
        run | plan)
            [ "$COMMAND" = plan ] && DRY_RUN=1
            trap 'on_err $? $LINENO "$BASH_COMMAND"' ERR
            trap on_exit EXIT
            cmd_run
            ;;
        probe) cmd_probe ;;
        diagnose) cmd_diagnose ;;
        status) cmd_status ;;
        list-steps) cmd_list_steps ;;
        mail-test) cmd_mail_test ;;
    esac
}

main "$@"
