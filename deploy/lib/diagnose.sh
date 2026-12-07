# shellcheck shell=bash
# Diagnostics report: everything an operator (or an agent over ssh) needs to debug a failed bootstrap
# or deploy without poking around. Plain text in `=== section ===` blocks; every line is redacted.
#
#   diag_report <deploy-dir>             → stdout
# Needs: lib/common.sh (redact, env_keys_masked, env_get), lib/probe.sh (probe_run, tables) and
# lib/mail.sh (mail_settings, mail_check_records).

_diag_section() { printf '\n=== %s ===\n' "$1"; }

# Runs a diagnostic command with a hard timeout; never fails the caller.
_diag_cmd() {
    printf '$ %s\n' "$*"
    timeout 30 "$@" 2>&1 || printf '(exit %s)\n' "$?"
}

diag_report() {
    local dir="${1:-/srv/raayti/deploy}"
    local env="$dir/.env"
    {
        trap - ERR
        set +e
        _diag_section "run"
        echo "generated: $(ts)  host: $(hostname)  user: $(id -un)"
        echo "deploy dir: $dir  env file: $env"
        [ -r "$dir/.release" ] && echo "release: $(cat "$dir/.release")  previous: $(cat "$dir/.release.previous" 2>/dev/null || echo none)"

        _diag_section "os"
        cat /etc/os-release 2>/dev/null | grep -E '^(PRETTY_NAME|VERSION_ID)='
        _diag_cmd uname -a
        _diag_cmd uptime

        _diag_section "cpu / memory / disk / inodes"
        echo "cpus: $(nproc 2>/dev/null)"
        _diag_cmd free -m
        _diag_cmd df -h -x tmpfs -x devtmpfs -x overlay
        _diag_cmd df -i -x tmpfs -x devtmpfs -x overlay
        _diag_cmd swapon --show

        _diag_section "docker"
        if command -v docker >/dev/null; then
            _diag_cmd docker version
            _diag_cmd docker info
            [ -r /etc/docker/daemon.json ] && { echo "--- /etc/docker/daemon.json"; cat /etc/docker/daemon.json; }
            _diag_cmd systemctl status docker --no-pager -n 20
        else
            echo "docker is not installed"
        fi

        if command -v docker >/dev/null && [ -f "$dir/compose.yaml" ]; then
            _diag_section "compose ps"
            (cd "$dir" && _diag_cmd docker compose ps -a)
            _diag_section "logs of unhealthy / exited / restarting services (last 200 lines each)"
            local svc state
            while read -r svc state; do
                [ -n "$svc" ] || continue
                case "$state" in
                    *unhealthy* | exited* | restarting* | dead* | created*)
                        echo "--- $svc ($state)"
                        (cd "$dir" && timeout 30 docker compose logs --no-color --tail 200 "$svc" 2>&1) || true
                        ;;
                esac
            done < <(cd "$dir" && timeout 30 docker compose ps -a --format '{{.Service}} {{.Status}}' 2>/dev/null | awk '{s=$1; $1=""; print s, tolower($0)}')
            echo "--- caddy (last 60 lines: TLS / ACME problems show here)"
            (cd "$dir" && timeout 30 docker compose logs --no-color --tail 60 caddy 2>&1) || true
        fi

        _diag_section "listening ports"
        _diag_cmd ss -ltnup

        _diag_section "dns of the configured domains"
        local d dom shop ip
        dom="$(env_get "$env" RAAYTI_DOMAIN)"
        shop="$(env_get "$env" RAAYTI_SHOP_DOMAIN)"
        ip="$(public_ip)"
        echo "public ip (as the internet sees it): ${ip:-unknown}"
        [ -n "$dom" ] || echo "(RAAYTI_DOMAIN not set yet)"
        shop="${shop:-$dom}"
        for d in ${dom:+"$dom" "api.$dom" "console.$dom" "dashboard.$dom" "admin.$dom" "demo-shop.admin.$dom"} ${shop:+"$shop" "demo-shop.$shop"}; do
            printf '%-40s %s\n' "$d" "$(getent ahostsv4 "$d" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ')"
        done

        _diag_section "outbound reachability (probe)"
        RAAYTI_REGISTRY_FOR_PROBE="$(env_get "$env" RAAYTI_REGISTRY)" probe_run >/dev/null 2>&1 || true
        probe_print_table

        _diag_section "mail (send-only MTA; the port-25 rows are smtp-out-25 in the probe above)"
        if [ -r "$env" ]; then
            mail_settings "$env"
            echo "from: $MAIL_FROM  helo: $MAIL_HOST  dkim selector: $MAIL_SELECTOR  relay: ${MAIL_RELAY:-none (direct)}  api SMTP_HOST: $MAIL_SMTP_HOST"
            echo "last mail step: port25=$(state_get mail.port25) records_missing=$(state_get mail.records_missing)"
            local dkim=""
            if command -v docker >/dev/null && [ -f "$dir/compose.yaml" ]; then
                dkim="$(cd "$dir" && timeout 30 docker compose exec -T mail raayti-mail dkim-record 2>/dev/null)" || dkim=""
            fi
            if command -v dig >/dev/null && [ -n "$ip" ]; then
                mail_check_records "$ip" "$dkim"
                echo "--- PTR / A / SPF / DKIM / DMARC (resolvers: $MAIL_DNS_SERVERS)"
                mail_check_print
            else
                echo "(dig or the public IP missing: DNS records not checked)"
            fi
            if command -v docker >/dev/null && [ -f "$dir/compose.yaml" ]; then
                echo "--- queue (postqueue -p)"
                (cd "$dir" && timeout 30 docker compose exec -T mail postqueue -p 2>&1 | tail -30) || true
                echo "--- mail log (last 60 lines)"
                (cd "$dir" && timeout 30 docker compose logs --no-color --no-log-prefix --tail 60 mail 2>&1) || true
            fi
        fi

        _diag_section "firewall"
        command -v ufw >/dev/null && _diag_cmd ufw status verbose || echo "ufw not installed"

        _diag_section "env file keys (values masked)"
        env_keys_masked "$env"

        _diag_section "bootstrap state"
        [ -r "$STATE_FILE" ] && grep -v '^redact' "$STATE_FILE" || echo "(no state file)"

        _diag_section "recent run logs"
        find "$RAAYTI_LOG_DIR" -maxdepth 1 -newermt '-7 days' -printf '%TY-%Tm-%Td %TH:%TM  %10s  %f\n' 2>/dev/null | sort | tail -15
    } 2>&1 | redact
}
