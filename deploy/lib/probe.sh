# shellcheck shell=bash disable=SC2034
# Network probe: for each host the server depends on, measure DNS, TCP, TLS, HTTP status, a content
# check and latency, with hard connect AND total timeouts (some filtered hosts accept TCP and then
# stall on the TLS ClientHello — a hang, not a refusal). Then pick upstream vs an Iranian mirror per
# ecosystem. Content checks exist because mirrors can answer a false 200 (an HTML landing page for
# every path) or be months stale. Field data: RUNBOOK.md §Iran network notes.
#
# Rows are kept in PROBE_ROWS (tab-separated) and printed as a table or JSON.

PROBE_CONNECT_TIMEOUT="${PROBE_CONNECT_TIMEOUT:-5}"
PROBE_MAX_TIME="${PROBE_MAX_TIME:-15}"
PROBE_ROWS=()

# Candidates, best first. Never add the mirrors rejected in RUNBOOK.md (mirror.0-1.ir is months stale,
# Liara's /pecl path is a false 200, iranrepo.ir presents the wrong certificate, …).
UBUNTU_MIRROR_CANDIDATES="${UBUNTU_MIRROR_CANDIDATES:-https://mirror.arvancloud.ir/ubuntu http://ir.archive.ubuntu.com/ubuntu}"
DOCKER_HUB_MIRROR_CANDIDATES="${DOCKER_HUB_MIRROR_CANDIDATES:-https://docker.arvancloud.ir https://docker-mirror.liara.ir}"
UBUNTU_UPSTREAM="${UBUNTU_UPSTREAM:-http://archive.ubuntu.com/ubuntu}"
# Alpine packages for the mail image build (deploy/mail). dl-cdn stalls from some Iranian hosts.
ALPINE_MIRROR_CANDIDATES="${ALPINE_MIRROR_CANDIDATES:-https://mirror.arvancloud.ir/alpine}"
ALPINE_UPSTREAM="${ALPINE_UPSTREAM:-https://dl-cdn.alpinelinux.org/alpine}"
DOCKER_APT_UPSTREAM="${DOCKER_APT_UPSTREAM:-https://download.docker.com/linux/ubuntu}"
# Ubuntu `-updates` Release older than this many days counts as a stale mirror.
APT_MAX_AGE_DAYS="${APT_MAX_AGE_DAYS:-10}"
# Release codename every apt suite is probed and written for (noble = 24.04, resolute = 26.04).
# shellcheck source=/dev/null
OS_CODENAME="${OS_CODENAME:-$(. /etc/os-release 2>/dev/null; printf '%s' "${VERSION_CODENAME:-${UBUNTU_CODENAME:-noble}}")}"

_host_of() {
    local u="${1#*://}"
    u="${u%%/*}"
    printf '%s' "${u%%:*}"
}

# probe_url <name> <url> <check> [extra curl args…]
#   check: release:<codename> | registry | manifest | html-ok | any | status:<code>
# Appends a row; returns 0 when the row's verdict is ok.
probe_url() {
    local name="$1" url="$2" check="$3"
    shift 3
    local host dns body hdr errf metrics rc code ctype t_conn t_tls t_total tcp tls content verdict note
    host="$(_host_of "$url")"
    dns="$(getent ahostsv4 "$host" 2>/dev/null | awk 'NR==1{print $1}')" || true
    [ -n "$dns" ] || dns="$(getent ahosts "$host" 2>/dev/null | awk 'NR==1{print $1}')" || true
    body="$(mktemp)"
    hdr="$(mktemp)"
    errf="$(mktemp)"
    rc=0
    metrics="$(curl -sS -o "$body" -D "$hdr" -L --max-redirs 3 \
        --connect-timeout "$PROBE_CONNECT_TIMEOUT" --max-time "$PROBE_MAX_TIME" \
        -A "raayti-bootstrap-probe" "$@" \
        -w '%{http_code}|%{content_type}|%{time_connect}|%{time_appconnect}|%{time_total}' \
        "$url" 2>"$errf")" || rc=$?
    local cerr
    cerr="$(head -c 300 "$errf")"
    # `|`, not a tab: IFS whitespace would merge an empty content type into the next field.
    IFS='|' read -r code ctype t_conn t_tls t_total <<<"$metrics"
    code="${code:-000}"
    tcp="fail"
    tls="-"
    awk -v t="${t_conn:-0}" 'BEGIN{exit !(t > 0)}' && tcp="ok"
    # curl can report a connect time even when the connect itself timed out; trust its message.
    case "$cerr" in *"Connection timed out after"* | *"Failed to connect"* | *"Could not resolve"* | *"Resolving timed out"*) tcp="fail" ;; esac
    if [ "${url%%://*}" = https ]; then
        if awk -v t="${t_tls:-0}" 'BEGIN{exit !(t > 0)}'; then tls="ok"; elif [ "$tcp" = ok ]; then tls="fail"; fi
    fi
    note=""
    case "$rc" in
        0) ;;
        6) note="DNS lookup failed for $host" ;;
        7) note="TCP connection refused by $host" ;;
        28)
            if [ "$tcp" = ok ] && [ "$tls" = fail ]; then
                note="$host accepted TCP then stalled on the TLS handshake (filtering signature)"
            elif [ "$tcp" = ok ]; then
                note="$host connected but the response stalled past ${PROBE_MAX_TIME}s"
            else
                note="TCP connect to $host timed out after ${PROBE_CONNECT_TIMEOUT}s"
            fi
            ;;
        35 | 60 | 51 | 58) note="TLS error talking to $host (curl $rc: certificate or handshake)" ;;
        *) note="curl exit $rc: ${cerr#curl: }" ;;
    esac
    content="-"
    if [ "$rc" = 0 ] || [ "$code" != 000 ]; then
        content="$(_probe_content "$check" "$code" "$ctype" "$body" "$hdr")"
    fi
    if [ "$content" = ok ]; then verdict="ok"; else verdict="fail"; fi
    [ -z "$note" ] && [ "$content" != ok ] && note="content check: $content"
    rm -f "$body" "$hdr" "$errf"
    local ms
    ms="$(awk -v t="${t_total:-0}" 'BEGIN{printf "%d", t * 1000}')"
    PROBE_ROWS+=("$name"$'\t'"$url"$'\t'"${dns:--}"$'\t'"$tcp"$'\t'"$tls"$'\t'"$code"$'\t'"$content"$'\t'"$ms"$'\t'"$verdict"$'\t'"$note")
    printf '%s probe %-22s %-60s dns=%s tcp=%s tls=%s http=%s content=%s %sms %s %s\n' \
        "$(ts)" "$name" "$url" "${dns:--}" "$tcp" "$tls" "$code" "$content" "$ms" "$verdict" "$note" >>"${LOG_FILE:-/dev/null}"
    [ "$verdict" = ok ]
}

_probe_content() {
    local check="$1" code="$2" ctype="$3" body="$4" hdr="$5"
    case "$check" in
        any) echo ok ;;
        status:*) [ "$code" = "${check#status:}" ] && echo ok || echo "http $code" ;;
        release:*)
            if [ "$code" != 200 ]; then echo "http $code"; return; fi
            if grep -qi '<html' "$body"; then echo "false-200 (html page)"; return; fi
            if ! grep -qE "^(Suite|Codename): ${check#release:}\$" "$body"; then echo "not an apt Release file"; return; fi
            local date age
            date="$(sed -n 's/^Date: //p' "$body" | head -1)"
            if [ -n "$date" ] && age=$(($(date +%s) - $(date -d "$date" +%s 2>/dev/null || date +%s))); then
                if [ "$age" -gt $((APT_MAX_AGE_DAYS * 86400)) ]; then echo "stale ($((age / 86400)) days old)"; return; fi
            fi
            echo ok
            ;;
        registry)
            # A Docker registry answers /v2/ with 200 or 401 AND the distribution header.
            if { [ "$code" = 200 ] || [ "$code" = 401 ]; } && grep -qi '^docker-distribution-api-version:' "$hdr"; then
                echo ok
            elif grep -qi '<html' "$body"; then
                echo "false-$code (html page, not a registry)"
            else
                echo "http $code, no registry header"
            fi
            ;;
        manifest)
            if [ "$code" = 200 ] && printf '%s' "$ctype" | grep -qiE 'application/vnd\.(docker|oci)\.'; then
                echo ok
            elif [ "$code" = 401 ] && grep -qi '^www-authenticate: *bearer' "$hdr" && grep -qi '^docker-distribution-api-version:' "$hdr"; then
                # Token-auth registry (anonymous pulls fetch a token first): a real registry, not a false 200.
                echo ok
            elif grep -qi '<html' "$body"; then
                echo "false-$code (html page, not a manifest)"
            else
                echo "http $code, content-type ${ctype:-none}"
            fi
            ;;
        acme) [ "$code" = 200 ] && grep -q '"newAccount"' "$body" && echo ok || echo "not an ACME directory (http $code)" ;;
        *) echo "unknown check $check" ;;
    esac
}

# probe_smtp <name> <host> [port]: can this box open an SMTP session to <host>? Reads the greeting
# (a `220` line) with a connect timeout and a total timeout; never sends mail. Many hosts drop
# outbound port 25 silently (a timeout) or reject it (a refusal) — both mean direct delivery from
# the on-box MTA cannot work (RUNBOOK.md §Email). Appends a row like probe_url.
probe_smtp() {
    local name="$1" host="$2" port="${3:-25}" dns start ms banner rc tcp content verdict note limit
    dns="$(getent ahostsv4 "$host" 2>/dev/null | awk 'NR==1{print $1}')" || true
    start="$(date +%s%N)"
    rc=0
    limit=$((PROBE_CONNECT_TIMEOUT * 2))
    # shellcheck disable=SC2016 # the inner script gets its values as arguments
    banner="$(timeout "$limit" bash -c '
        exec 3<>"/dev/tcp/$1/$2" || exit 7
        IFS= read -r -t "$3" line <&3 || exit 28
        printf "QUIT\r\n" >&3
        printf "%s" "$line"' _ "$host" "$port" "$limit" 2>/dev/null)" || rc=$?
    banner="${banner//$'\r'/}"
    ms=$((($(date +%s%N) - start) / 1000000))
    tcp=fail content="-" verdict=fail note=""
    if [ -z "$dns" ] && ! [[ "$host" =~ ^[0-9.]+$ ]]; then
        note="DNS lookup failed for $host"
    elif [ "$rc" = 0 ] && [[ "$banner" == 220* ]]; then
        tcp=ok content=ok verdict=ok
    elif [ "$rc" = 0 ] || [ "$rc" = 28 ]; then
        tcp=ok content="no 220 greeting"
        note="$host:$port accepted TCP but sent no SMTP greeting (${banner:0:60})"
    elif [ "$rc" = 124 ]; then
        note="TCP $port to $host timed out after ${limit}s (outbound SMTP silently dropped?)"
    else
        note="TCP $port to $host refused or unreachable (outbound SMTP blocked?)"
    fi
    PROBE_ROWS+=("$name"$'\t'"smtp://$host:$port"$'\t'"${dns:--}"$'\t'"$tcp"$'\t'"-"$'\t'"-"$'\t'"$content"$'\t'"$ms"$'\t'"$verdict"$'\t'"$note")
    printf '%s probe %-22s smtp://%s:%s dns=%s tcp=%s %sms %s %s\n' "$(ts)" "$name" "$host" "$port" "${dns:--}" "$tcp" "$ms" "$verdict" "$note" >>"${LOG_FILE:-/dev/null}"
    [ "$verdict" = ok ]
}

# Receiving mail servers of the big mailbox providers, used to test outbound port 25. Override with
# SMTP_PROBE_HOSTS (space-separated host[:port]).
SMTP_PROBE_HOSTS_DEFAULT="gmail-smtp-in.l.google.com outlook-com.olc.protection.outlook.com"

# probe_smtp_hosts: one row per host in SMTP_PROBE_HOSTS; returns 0 when at least one answered.
probe_smtp_hosts() {
    local h any=1
    for h in ${SMTP_PROBE_HOSTS:-$SMTP_PROBE_HOSTS_DEFAULT}; do
        if [[ "$h" == *:* ]]; then probe_smtp "smtp-out-25" "${h%%:*}" "${h##*:}" && any=0; else probe_smtp "smtp-out-25" "$h" 25 && any=0; fi
    done
    return $any
}

probe_reset() { PROBE_ROWS=(); }

probe_print_table() {
    printf '%-22s %-6s %-5s %-5s %-5s %-30s %7s  %s\n' NAME VERDICT TCP TLS HTTP CONTENT MS "URL / NOTE"
    local row name url dns tcp tls code content ms verdict note
    for row in "${PROBE_ROWS[@]}"; do
        IFS=$'\t' read -r name url dns tcp tls code content ms verdict note <<<"$row"
        printf '%-22s %-6s %-5s %-5s %-5s %-30.30s %7s  %s (%s)%s\n' "$name" "$verdict" "$tcp" "$tls" "$code" "$content" "$ms" "$url" "$dns" "${note:+ — $note}"
    done
}

probe_json() {
    local row name url dns tcp tls code content ms verdict note first=1
    printf '['
    for row in "${PROBE_ROWS[@]}"; do
        IFS=$'\t' read -r name url dns tcp tls code content ms verdict note <<<"$row"
        [ $first = 1 ] || printf ','
        first=0
        printf '{"name":%s,"url":%s,"dns":%s,"tcp":%s,"tls":%s,"http":%s,"content":%s,"ms":%s,"verdict":%s,"note":%s}' \
            "$(json_str "$name")" "$(json_str "$url")" "$(json_str "$dns")" "$(json_str "$tcp")" "$(json_str "$tls")" \
            "$(json_str "$code")" "$(json_str "$content")" "${ms:-0}" "$(json_str "$verdict")" "$(json_str "$note")"
    done
    printf ']'
}

# Note column of the last row named $1.
_probe_note() {
    local row
    for row in "${PROBE_ROWS[@]}"; do
        [ "${row%%$'\t'*}" = "$1" ] && { cut -f10 <<<"$row"; return 0; }
    done
    return 0
}

# Milliseconds of the last row whose name is $1 (0 when absent).
_probe_ms() {
    local row
    for row in "${PROBE_ROWS[@]}"; do
        [ "${row%%$'\t'*}" = "$1" ] && { printf '%s' "$(cut -f8 <<<"$row")"; return; }
    done
    printf 0
}

# probe_run: measures everything and sets the decisions
#   PICK_UBUNTU_MIRROR   apt base URL to use (empty = keep the image's sources)
#   PICK_DOCKER_APT      "upstream" | <mirror URL> | "distro" (Ubuntu's docker.io packages)
#   PICK_HUB_MIRRORS     space-separated registry-mirrors for dockerd (may be empty)
#   PICK_APK_MIRROR      Alpine base URL for the mail image build (empty = dl-cdn)
# Inputs: MIRRORS=auto|iran|none and the explicit overrides UBUNTU_APT_MIRROR, DOCKER_APT_MIRROR,
# DOCKER_HUB_MIRRORS (explicit mirrors replace the candidates, and are used only if they pass).
# Slow = upstream slower than MIRROR_SLOW_MS (default 3000) on the probe request.
probe_run() {
    local mode="${MIRRORS:-auto}" slow="${MIRROR_SLOW_MS:-3000}" c up_ok up_ms
    probe_reset
    PICK_UBUNTU_MIRROR="" PICK_DOCKER_APT="upstream" PICK_HUB_MIRRORS="" PICK_APK_MIRROR=""

    # --- Ubuntu apt
    up_ok=0
    probe_url ubuntu-upstream "$UBUNTU_UPSTREAM/dists/$OS_CODENAME-updates/Release" "release:$OS_CODENAME-updates" && up_ok=1
    up_ms="$(_probe_ms ubuntu-upstream)"
    local ubuntu_pick=""
    for c in ${UBUNTU_APT_MIRROR:-$UBUNTU_MIRROR_CANDIDATES}; do
        if probe_url "ubuntu-mirror" "$c/dists/$OS_CODENAME-updates/Release" "release:$OS_CODENAME-updates"; then
            [ -z "$ubuntu_pick" ] && ubuntu_pick="$c"
        fi
    done
    if [ -n "${UBUNTU_APT_MIRROR:-}" ]; then
        # An explicit mirror is still only used when it passes the content check.
        PICK_UBUNTU_MIRROR="$ubuntu_pick"
    elif [ "$mode" = iran ] || { [ "$mode" = auto ] && { [ $up_ok = 0 ] || [ "$up_ms" -gt "$slow" ]; }; }; then
        PICK_UBUNTU_MIRROR="$ubuntu_pick"
    fi
    [ "$mode" = none ] && [ -z "${UBUNTU_APT_MIRROR:-}" ] && PICK_UBUNTU_MIRROR=""

    # --- Docker's apt repo (unknown reachability from Iran): upstream, explicit mirror, or distro packages
    local docker_apt_ok=0
    if [ -n "${DOCKER_APT_MIRROR:-}" ]; then
        probe_url docker-apt-mirror "$DOCKER_APT_MIRROR/dists/$OS_CODENAME/Release" "release:$OS_CODENAME" && docker_apt_ok=1
        if [ $docker_apt_ok = 1 ]; then PICK_DOCKER_APT="$DOCKER_APT_MIRROR"; else PICK_DOCKER_APT="distro"; fi
    else
        probe_url docker-apt-upstream "$DOCKER_APT_UPSTREAM/dists/$OS_CODENAME/Release" "release:$OS_CODENAME" && docker_apt_ok=1
        [ $docker_apt_ok = 1 ] || PICK_DOCKER_APT="distro"
    fi

    # --- Docker Hub (base images: postgres, redis, caddy, minio)
    up_ok=0
    probe_url dockerhub-upstream "https://registry-1.docker.io/v2/" registry && up_ok=1
    up_ms="$(_probe_ms dockerhub-upstream)"
    local hub_ok=()
    for c in ${DOCKER_HUB_MIRRORS:-$DOCKER_HUB_MIRROR_CANDIDATES}; do
        if probe_url "dockerhub-mirror" "$c/v2/" registry &&
            probe_url "dockerhub-mirror-manifest" "$c/v2/library/alpine/manifests/latest" manifest \
                -H 'Accept: application/vnd.oci.image.index.v1+json' \
                -H 'Accept: application/vnd.docker.distribution.manifest.list.v2+json' \
                -H 'Accept: application/vnd.docker.distribution.manifest.v2+json'; then
            hub_ok+=("$c")
        fi
    done
    if [ -n "${DOCKER_HUB_MIRRORS:-}" ]; then
        PICK_HUB_MIRRORS="${hub_ok[*]:-}"
    elif [ "$mode" = iran ] || { [ "$mode" = auto ] && { [ $up_ok = 0 ] || [ "$up_ms" -gt "$slow" ]; }; }; then
        PICK_HUB_MIRRORS="${hub_ok[*]:-}"
    fi

    # --- Alpine apk (the mail image): upstream unless it fails or is slow, or mirrors are forced
    up_ok=0
    probe_url alpine-upstream "$ALPINE_UPSTREAM/latest-stable/main/x86_64/APKINDEX.tar.gz" any && up_ok=1
    up_ms="$(_probe_ms alpine-upstream)"
    local apk_pick=""
    for c in $ALPINE_MIRROR_CANDIDATES; do
        if probe_url alpine-mirror "$c/latest-stable/main/x86_64/APKINDEX.tar.gz" any; then
            [ -z "$apk_pick" ] && apk_pick="$c"
        fi
    done
    if [ "$mode" = iran ] || { [ "$mode" = auto ] && { [ $up_ok = 0 ] || [ "$up_ms" -gt "$slow" ]; }; }; then
        PICK_APK_MIRROR="$apk_pick"
    fi

    # --- Raayti registry, GitHub (for --repo clones), the ACME CA, public-IP echo services
    local reg="${RAAYTI_REGISTRY_FOR_PROBE:-}"
    if [ -n "$reg" ]; then
        local scheme=https
        _is_insecure_registry "${reg%%/*}" && scheme=http
        probe_url raayti-registry "$scheme://${reg%%/*}/v2/" registry || true
    fi
    probe_url github "https://codeload.github.com/" any || true
    probe_url acme-ca "${CADDY_ACME_CA_FOR_PROBE:-https://acme-v02.api.letsencrypt.org/directory}" acme || true

    # Outbound SMTP (port 25) for the on-box MTA's direct delivery. Informational: never critical.
    probe_smtp_hosts || true

    local extra name url
    for extra in ${PROBE_EXTRA:-}; do
        name="${extra%%=*}"
        url="${extra#*=}"
        probe_url "$name" "$url" "${PROBE_EXTRA_CHECK:-registry}" || true
    done
}

_is_insecure_registry() {
    local h
    for h in ${INSECURE_REGISTRIES:-}; do [ "$h" = "$1" ] && return 0; done
    return 1
}

# Public IPv4 of this box as the internet sees it (several echo services, short timeouts).
public_ip() {
    local u ip
    for u in https://api.ipify.org https://ifconfig.me/ip https://icanhazip.com; do
        ip="$(curl -fsS --connect-timeout 4 --max-time 8 "$u" 2>/dev/null | tr -d '[:space:]')" || true
        if [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
            printf '%s' "$ip"
            return 0
        fi
    done
    ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i <= NF; i++) if ($i == "src") print $(i + 1)}'
}
