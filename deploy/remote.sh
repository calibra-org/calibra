#!/usr/bin/env bash
# Drive a server from your machine (or from an agent's shell) over ssh: copy this deploy/ directory to
# it, run bootstrap.sh there with the output streamed, pass its exit code through, and pull the run's
# log + JSON summary back into deploy/.runs/<host>/. Nothing on the server needs GitHub access.
# shellcheck disable=SC2029 # remote command lines are built locally on purpose
set -euo pipefail

SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REMOTE_DIR="${REMOTE_DIR:-/srv/raayti/deploy}"
EXIT_SSH=18

usage() {
    cat <<'EOF'
Usage: remote.sh [ssh options] <target> [command] [args…]

  <target>        an ssh config Host or user@ip (root, or a user with passwordless sudo)

ssh options (passed to ssh; rsync is not needed — files travel as a tar stream)
  -p PORT   -i IDENTITY_FILE   -o OPTION=VALUE (repeatable)   -J JUMP_HOST

Commands
  bootstrap [flags]     copy deploy/ to the server and run bootstrap.sh (default command). A
                        `--config FILE` is uploaded to /root/raayti-bootstrap.env (0600) first.
  plan [flags]          copy + bootstrap.sh plan (dry run)
  probe [flags]         copy + bootstrap.sh probe (network table; add --json)
  diagnose [--json]     diagnostics report from the server
  status [--json]       release, containers, health, last run
  mail-test --to ADDR [--direct] [--wait S] [--json]
                        send one test email and report the MTA's outcome (sent / deferred /
                        bounced + reason); exit 19 when it was not delivered
  logs [service] [-n N] last N (default 200) lines of a compose service, or the last bootstrap log
  deploy <tag>          copy deploy/ and run ./deploy.sh <tag> on the server
  fetch                 pull the latest bootstrap/deploy logs + latest.json into deploy/.runs/<host>/
  sync                  copy deploy/ only

Exit codes: bootstrap.sh's own (see bootstrap.sh --help), or 18 when ssh itself fails.

Examples
  deploy/remote.sh root@203.0.113.10 probe --registry registry.example.ir/raayti
  deploy/remote.sh staging-vps plan --config deploy/staging.env
  deploy/remote.sh staging-vps bootstrap --yes --config deploy/staging.env --json
  deploy/remote.sh staging-vps bootstrap --only tls
  deploy/remote.sh -p 2222 -i ~/.ssh/raayti root@203.0.113.10 status
  deploy/remote.sh staging-vps mail-test --to you@gmail.com --json
EOF
}

SSH_OPTS=(-o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=8)
while [ "$#" -gt 0 ]; do
    case "$1" in
        -h | --help) usage; exit 0 ;;
        -p) SSH_OPTS+=(-p "$2"); shift 2 ;;
        -i) SSH_OPTS+=(-i "$2"); shift 2 ;;
        -o) SSH_OPTS+=(-o "$2"); shift 2 ;;
        -J) SSH_OPTS+=(-J "$2"); shift 2 ;;
        -*) echo "remote.sh: unknown option $1" >&2; exit 2 ;;
        *) break ;;
    esac
done
[ "$#" -ge 1 ] || { usage >&2; exit 2; }
TARGET="$1"
shift
CMD="${1:-bootstrap}"
[ "$#" -gt 0 ] && shift

HOST_LABEL="$(printf '%s' "${TARGET#*@}" | tr -c 'A-Za-z0-9._-' '_')"
RUNS_DIR="$SELF_DIR/.runs/$HOST_LABEL"

say() { printf 'remote: %s\n' "$*" >&2; }

ssh_run() { ssh "${SSH_OPTS[@]}" "$TARGET" "$@"; }

# `sudo -n` unless we are root already; a missing sudo rule fails fast instead of prompting.
SUDO=""
check_ssh() {
    local who
    if ! who="$(ssh_run -o BatchMode=yes 'id -un' 2>&1)"; then
        say "cannot ssh to $TARGET: $who"
        exit "$EXIT_SSH"
    fi
    who="$(printf '%s' "$who" | tail -n1)"
    if [ "$who" != root ]; then
        ssh_run -o BatchMode=yes 'sudo -n true' >/dev/null 2>&1 || { say "$who has no passwordless sudo on $TARGET"; exit "$EXIT_SSH"; }
        SUDO="sudo -n"
    fi
    say "connected to $TARGET as $who"
}

sync_deploy() {
    say "copying $SELF_DIR → $TARGET:$REMOTE_DIR"
    tar -C "$SELF_DIR" --exclude=./.env --exclude=./.release --exclude=./.release.previous --exclude=./.runs \
        --exclude='./rehearsal/.state' --exclude='./caddy/certs/*.pem' --exclude='./caddy/sites/*.caddy' -czf - . |
        ssh_run "$SUDO mkdir -p '$REMOTE_DIR' && $SUDO tar -C '$REMOTE_DIR' --no-same-owner -xzf - && $SUDO chmod +x '$REMOTE_DIR'/*.sh && { ! id deploy >/dev/null 2>&1 || $SUDO chown -R deploy:deploy '$REMOTE_DIR'; }" ||
        { say "copy failed"; exit "$EXIT_SSH"; }
}

# Uploads a local --config file and rewrites the flag to the remote path.
ARGS=()
prepare_args() {
    while [ "$#" -gt 0 ]; do
        case "$1" in
            --config | --registry-password-file)
                local remote="/root/raayti-bootstrap.env"
                [ "$1" = --registry-password-file ] && remote="/root/raayti-registry-token"
                [ -r "$2" ] || { say "cannot read $2"; exit 2; }
                ssh_run "$SUDO sh -c 'umask 077 && cat > \"$remote\" && chmod 600 \"$remote\"'" <"$2" || exit "$EXIT_SSH"
                say "uploaded $2 → $remote (0600)"
                ARGS+=("$1" "$remote")
                shift 2
                ;;
            *) ARGS+=("$1"); shift ;;
        esac
    done
}

quote_args() { [ "$#" -gt 0 ] && printf '%q ' "$@"; }

fetch_logs() {
    mkdir -p "$RUNS_DIR"
    local stamp name
    stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    for name in bootstrap-latest.log deploy-latest.log latest.json; do
        if ssh_run "$SUDO test -e /var/log/raayti/$name" 2>/dev/null; then
            ssh_run "$SUDO cat /var/log/raayti/$name" >"$RUNS_DIR/$stamp-$name" 2>/dev/null || true
            chmod 600 "$RUNS_DIR/$stamp-$name"
            say "saved $RUNS_DIR/$stamp-$name"
        fi
    done
}

run_remote_bootstrap() {
    local sub="$1"
    shift
    prepare_args "$@"
    local rc=0
    ssh_run "$SUDO $REMOTE_DIR/bootstrap.sh $sub $(quote_args "${ARGS[@]+"${ARGS[@]}"}")" || rc=$?
    if [ "$rc" = 255 ]; then
        say "ssh connection failed during the run"
        rc=$EXIT_SSH
    fi
    case "$sub" in run | plan) fetch_logs ;; esac
    say "bootstrap.sh $sub exited $rc"
    return "$rc"
}

check_ssh
case "$CMD" in
    bootstrap | run) sync_deploy; run_remote_bootstrap run "$@" ;;
    plan) sync_deploy; run_remote_bootstrap plan "$@" ;;
    probe) sync_deploy; run_remote_bootstrap probe "$@" ;;
    diagnose) run_remote_bootstrap diagnose "$@" ;;
    status) run_remote_bootstrap status "$@" ;;
    mail-test) run_remote_bootstrap mail-test "$@" ;;
    logs)
        svc="" n=200
        while [ "$#" -gt 0 ]; do
            case "$1" in -n) n="$2"; shift 2 ;; *) svc="$1"; shift ;; esac
        done
        if [ -n "$svc" ]; then
            ssh_run "cd '$REMOTE_DIR' && $SUDO docker compose logs --no-color --tail '$n' '$svc'"
        else
            ssh_run "$SUDO tail -n '$n' /var/log/raayti/bootstrap-latest.log"
        fi
        ;;
    deploy)
        [ "$#" -ge 1 ] || { say "deploy needs a tag"; exit 2; }
        sync_deploy
        rc=0
        ssh_run "cd '$REMOTE_DIR' && $SUDO ./deploy.sh $(printf '%q' "$1")" || rc=$?
        fetch_logs
        exit "$rc"
        ;;
    fetch) fetch_logs ;;
    sync) sync_deploy ;;
    *) say "unknown command $CMD"; usage >&2; exit 2 ;;
esac
