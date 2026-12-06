# shellcheck shell=bash disable=SC2034
# Shared helpers for bootstrap.sh and deploy.sh: run logs, console output, secret redaction,
# exit codes, the step state file and small JSON writers. Sourced, never executed.
#
# Logging model (log_open):
#   quiet  stdout+stderr of every command go to the log file only; the console (fd 3) gets step
#          headers, ✓/✗ lines and failure excerpts. Used by bootstrap.sh.
#   tee    everything goes to the console AND the log file. Used by deploy.sh.
# Log files: $RAAYTI_LOG_DIR/<name>-<UTC stamp>.log (0600) + <name>-latest.log symlink.
# Secret values from the env file (and $RAAYTI_REDACT_FILE) are masked in every line we echo, and
# the whole log file is swept once more on exit.

RAAYTI_LOG_DIR="${RAAYTI_LOG_DIR:-/var/log/raayti}"
RAAYTI_STATE_DIR="${RAAYTI_STATE_DIR:-/var/lib/raayti}"
RAAYTI_REDACT_FILE="${RAAYTI_REDACT_FILE:-$RAAYTI_STATE_DIR/redact.list}"
LOG_FILE="${LOG_FILE:-}"
LOG_MODE="${LOG_MODE:-tee}"
ENV_FILE_FOR_REDACT="${ENV_FILE_FOR_REDACT:-}"

# Exit codes, one per failure class (documented in bootstrap.sh --help and RUNBOOK.md).
readonly EXIT_OK=0 EXIT_GENERIC=1 EXIT_USAGE=2
readonly EXIT_PREFLIGHT=10 EXIT_NETWORK=11 EXIT_DOCKER=12 EXIT_CONFIG=13 EXIT_REGISTRY=14
readonly EXIT_DATABASE=15 EXIT_HEALTH=16 EXIT_TLS=17 EXIT_SSH=18 EXIT_MAIL=19 EXIT_BACKUP=20

# ------------------------------------------------------------------------------ console + log

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
    C_RED=$'\e[31m' C_GREEN=$'\e[32m' C_YELLOW=$'\e[33m' C_BLUE=$'\e[34m' C_DIM=$'\e[2m' C_BOLD=$'\e[1m' C_OFF=$'\e[0m'
else
    C_RED='' C_GREEN='' C_YELLOW='' C_BLUE='' C_DIM='' C_BOLD='' C_OFF=''
fi

ts() { date -u +%FT%TZ; }

# Writes a line to the console (fd 3 in quiet mode) and, without colour, to the log.
_emit() {
    local colour="$1"
    shift
    local line
    line="$(printf '%s' "$*" | redact)"
    if [ "$LOG_MODE" = quiet ] && [ -n "$LOG_FILE" ]; then
        printf '%s%s%s\n' "$colour" "$line" "${colour:+$C_OFF}" >&3
        printf '%s %s\n' "$(ts)" "$line" >>"$LOG_FILE"
    else
        printf '%s%s%s\n' "$colour" "$line" "${colour:+$C_OFF}"
    fi
}
say() { _emit "" "$*"; }
info() { _emit "$C_DIM" "  $*"; }
ok() { _emit "$C_GREEN" "✓ $*"; }
warn() { _emit "$C_YELLOW" "! $*"; }
err() { _emit "$C_RED" "✗ $*"; }
header() { _emit "$C_BOLD$C_BLUE" "$*"; }

# log_open <name> <quiet|tee>
log_open() {
    local name="$1" mode="${2:-tee}" stamp
    stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    # Created 0700; an existing directory keeps its mode (bootstrap makes it 2770 root:deploy so the
    # deploy user's deploy.sh runs can log too).
    [ -d "$RAAYTI_LOG_DIR" ] || install -d -m 700 "$RAAYTI_LOG_DIR" 2>/dev/null || true
    if ! [ -w "$RAAYTI_LOG_DIR" ]; then
        RAAYTI_LOG_DIR="${TMPDIR:-/tmp}/raayti-logs"
        install -d -m 700 "$RAAYTI_LOG_DIR"
    fi
    LOG_FILE="$RAAYTI_LOG_DIR/$name-$stamp.log"
    LOG_STAMP="$stamp"
    LOG_MODE="$mode"
    (umask 077 && : >"$LOG_FILE")
    ln -sfn "$(basename "$LOG_FILE")" "$RAAYTI_LOG_DIR/$name-latest.log"
    if [ "$mode" = quiet ]; then
        exec 3>&1 4>&2
        exec >>"$LOG_FILE" 2>&1
    else
        exec 3>&1 4>&2
        exec > >(tee -a "$LOG_FILE") 2>&1
    fi
    printf '%s ==== %s run started (pid %s, user %s, host %s)\n' "$(ts)" "$name" "$$" "$(id -un)" "$(hostname)" >>"$LOG_FILE"
}

# Re-redacts the whole log file in place (belt and braces: catches anything a command printed).
log_seal() {
    [ -n "$LOG_FILE" ] && [ -f "$LOG_FILE" ] || return 0
    local tmp="$LOG_FILE.tmp"
    redact <"$LOG_FILE" >"$tmp" 2>/dev/null && cat "$tmp" >"$LOG_FILE"
    rm -f "$tmp"
}

# ------------------------------------------------------------------------------ redaction

# Secret values: env-file keys that look secret, plus one value per line of RAAYTI_REDACT_FILE.
_secret_values() {
    local f="${ENV_FILE_FOR_REDACT:-}"
    if [ -n "$f" ] && [ -r "$f" ]; then
        awk -F= '/^[A-Z0-9_]+=/{k=$1; v=substr($0, length($1)+2); gsub(/^["'"'"']|["'"'"']$/, "", v);
            if (k ~ /(PASSWORD|SECRET|_KEY|TOKEN|SALT|ACCESS_KEY_ID|_DSN)$/ && length(v) >= 6) print v}' "$f"
    fi
    if [ -r "$RAAYTI_REDACT_FILE" ]; then
        awk 'length($0) >= 6' "$RAAYTI_REDACT_FILE"
    fi
}

# stdin → stdout with every secret value replaced by ******** (literal match, no regex).
redact() {
    local secrets
    secrets="$(_secret_values 2>/dev/null || true)"
    if [ -z "$secrets" ]; then
        cat
        return 0
    fi
    awk -v list="$secrets" 'BEGIN { n = split(list, s, "\n") }
        { line = $0
          for (i = 1; i <= n; i++) {
            if (s[i] == "") continue
            out = ""
            while ((p = index(line, s[i])) > 0) { out = out substr(line, 1, p - 1) "********"; line = substr(line, p + length(s[i])) }
            line = out line
          }
          print line }'
}

# Remembers a value to mask from now on (operator password, registry token, …).
redact_add() {
    [ -n "${1:-}" ] || return 0
    mkdir -p "$RAAYTI_STATE_DIR" && chmod 700 "$RAAYTI_STATE_DIR"
    (umask 077 && printf '%s\n' "$1" >>"$RAAYTI_REDACT_FILE")
}

# ------------------------------------------------------------------------------ commands

DRY_RUN="${DRY_RUN:-0}"

# x <cmd…>: run a command with its output in the log; logs the redacted command line, exit code
# and duration. In dry-run mode only prints what it would run.
x() {
    local cmdline rc start
    cmdline="$(printf '%q ' "$@" | redact)"
    if [ "$DRY_RUN" = 1 ]; then
        say "  would run: $cmdline"
        return 0
    fi
    start=$(date +%s)
    printf '%s $ %s\n' "$(ts)" "$cmdline"
    rc=0
    "$@" || rc=$?
    printf '%s   → exit %s in %ss\n' "$(ts)" "$rc" "$(($(date +%s) - start))"
    return "$rc"
}

# retry <attempts> <base-delay-s> <cmd…>: exponential backoff, logs every failed attempt.
retry() {
    local attempts="$1" delay="$2" n=1 rc
    shift 2
    while :; do
        rc=0
        "$@" || rc=$?
        [ "$rc" -eq 0 ] && return 0
        [ "$n" -ge "$attempts" ] && return "$rc"
        printf '%s   attempt %s/%s failed (exit %s); retrying in %ss\n' "$(ts)" "$n" "$attempts" "$rc" "$delay"
        sleep "$delay"
        n=$((n + 1))
        delay=$((delay * 2))
    done
}

# ------------------------------------------------------------------------------ env files

# env_get <file> <KEY>: last value of KEY, surrounding quotes stripped. Empty when absent.
env_get() {
    [ -r "$1" ] || return 0
    awk -F= -v k="$2" '$1 == k { v = substr($0, length($1) + 2) } END { gsub(/^["'"'"']|["'"'"']$/, "", v); print v }' "$1"
}

# env_set <file> <KEY> <value>: replace the KEY line in place or append it (literal-safe).
env_set() {
    local file="$1" key="$2" value="$3" tmp
    case "$value" in *[[:space:]\#\"\']*) value="'${value//\'/}'" ;; esac
    tmp="$(mktemp "$file.XXXXXX")"
    awk -F= -v k="$key" -v v="$value" 'BEGIN { done = 0 }
        $1 == k { if (!done) { print k "=" v; done = 1 }; next } { print }
        END { if (!done) print k "=" v }' "$file" >"$tmp"
    chmod 600 "$tmp"
    chown --reference="$file" "$tmp" 2>/dev/null || true
    mv "$tmp" "$file"
}

# Key names of an env file with values masked (diagnostics): KEY=<set:N chars> / KEY=<empty>.
env_keys_masked() {
    [ -r "$1" ] || { echo "(no env file at $1)"; return 0; }
    awk -F= '/^[A-Z0-9_]+=/{ v = substr($0, length($1) + 2); if (length(v)) print $1 "=<set:" length(v) " chars>"; else print $1 "=<empty>" }' "$1"
}

# ------------------------------------------------------------------------------ state

STATE_FILE="${STATE_FILE:-$RAAYTI_STATE_DIR/bootstrap.state}"

state_get() { env_get "$STATE_FILE" "$1"; }
state_set() {
    [ "$DRY_RUN" = 1 ] && return 0
    mkdir -p "$(dirname "$STATE_FILE")"
    [ -f "$STATE_FILE" ] || (umask 077 && : >"$STATE_FILE")
    env_set "$STATE_FILE" "$1" "$2"
}
state_del() {
    [ -f "$STATE_FILE" ] || return 0
    local tmp
    tmp="$(mktemp "$STATE_FILE.XXXXXX")"
    awk -F= -v k="$1" '$1 != k' "$STATE_FILE" >"$tmp" && mv "$tmp" "$STATE_FILE"
}

# ------------------------------------------------------------------------------ json

json_str() {
    local s="$1"
    s="${s//\\/\\\\}"
    s="${s//\"/\\\"}"
    s="${s//$'\n'/\\n}"
    s="${s//$'\r'/}"
    s="${s//$'\t'/\\t}"
    printf '"%s"' "$s"
}
