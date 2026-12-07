#!/usr/bin/env bash
# Local rehearsal of a staging server: a privileged Ubuntu 24.04 container with systemd + sshd plays
# the VPS, a registry:2 container plays the image registry, a pull-through cache plays the Docker Hub
# mirror. The real deploy/remote.sh drives the real deploy/bootstrap.sh over real ssh.
#
#   rehearsal.sh all          edge layouts → deploy rollback → build (if needed) → up → probe test → bootstrap → mail
#                             checks → re-run → smoke (incl. mail delivery + DKIM) → down
#   rehearsal.sh edge-layouts the Caddyfile's host routing, one apex and two (edge-layouts.sh)
#   rehearsal.sh deploy-rollback  deploy.sh's release and rollback paths against stub docker/curl,
#                             incl. a rollback to a tag without a marketing image (deploy-rollback.sh)
#   rehearsal.sh build [--rebuild] [api|platform|admin|web|marketing …]   build the images (staging domains baked
#                             in) and push them; names limit a rebuild to those images
#   rehearsal.sh up           registry, mirror, fake mirrors, mail catcher (the test domain's "MX"),
#                             VPS container (sshd on 127.0.0.1:14022)
#   rehearsal.sh probe-test   probe with a false-200 mirror and a TLS-stalling host; assert both fail
#   rehearsal.sh bootstrap    remote.sh … bootstrap --yes --config rehearsal.env (+ the catcher route)
#   rehearsal.sh mail-assert  the bootstrap summary reports blocked port 25 + PTR as next actions, exit 0
#   rehearsal.sh smoke        smoke.sh against https://127.0.0.1:14443
#   rehearsal.sh ssh [cmd]    shell on the VPS
#   rehearsal.sh down [--purge]   remove raayti-rehearsal-* containers/network/VPS volumes; --purge
#                                 also drops the registry + mirror volumes (the built images)
#
# Ports (127.0.0.1 only, clear of spin's 131xx): 14080 http, 14443 https, 14022 ssh, 14500 registry,
# 14825 the mail catcher's API/UI.
# Only resources named raayti-rehearsal* are ever touched.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY="$(dirname "$HERE")"
REPO="$(dirname "$DEPLOY")"
STATE="$HERE/.state"
P=raayti-rehearsal
NET=$P
VPS=$P-vps
TAG=rehearsal
# One apex, like staging.raayti.com: shops at <slug>.staging.raayti.localhost beside api./console.
DOMAIN=staging.raayti.localhost
SHOP_DOMAIN=$DOMAIN
REG_HOST_PORT=14500
SSH_PORT=14022
KEY="$STATE/id_ed25519"
MX=$P-mx
MAIL_TEST_DOMAIN=example.test

say() { printf '\n\033[1;34m== %s\033[0m\n' "$*"; }
die() { printf '\033[31mrehearsal: %s\033[0m\n' "$*" >&2; exit 1; }

remote() {
    "$DEPLOY/remote.sh" -p "$SSH_PORT" -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
        -o LogLevel=ERROR root@127.0.0.1 "$@"
}
vps_ssh() {
    ssh -p "$SSH_PORT" -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR \
        -o BatchMode=yes -o ConnectTimeout=5 root@127.0.0.1 "$@"
}

# CPU ticks (utime + stime) of every process matching the heavy-job pattern, summed.
heavy_ticks() {
    local pid sum=0 t
    for pid in $(pgrep -f "next build|ace test|vitest|turbo run build|docker build" || true); do
        [ "$pid" = "$$" ] && continue
        t="$(awk '{print $14 + $15}' "/proc/$pid/stat" 2>/dev/null || echo 0)"
        sum=$((sum + t))
    done
    echo "$sum"
}

# The machine once ran out of RAM: one heavy job at a time. A matching process that burns no CPU
# (a hung test runner left behind) does not count; one that is working does.
wait_for_heavy_jobs() {
    local n=0 a b
    while :; do
        a="$(heavy_ticks)"
        sleep 5
        b="$(heavy_ticks)"
        [ $((b - a)) -lt 100 ] && return 0
        [ $n = 0 ] && echo "waiting for another heavy job to finish: $(pgrep -af 'next build|ace test|vitest|turbo run build|docker build' | head -3 | cut -c1-120)"
        n=$((n + 1))
        sleep 55
    done
}

registry_has() { curl -fsS "http://127.0.0.1:$REG_HOST_PORT/v2/raayti/raayti-$1/tags/list" 2>/dev/null | grep -q "\"$TAG\""; }

ensure_registry() {
    docker network inspect "$NET" >/dev/null 2>&1 || docker network create "$NET" >/dev/null
    if ! docker container inspect $P-registry >/dev/null 2>&1; then
        docker run -d --name $P-registry --network "$NET" --restart unless-stopped \
            -p 127.0.0.1:$REG_HOST_PORT:5000 -v $P-registry-data:/var/lib/registry registry:2 >/dev/null
    fi
    docker start $P-registry >/dev/null
    for _ in $(seq 1 20); do curl -fsS "http://127.0.0.1:$REG_HOST_PORT/v2/" >/dev/null 2>&1 && return 0; sleep 1; done
    die "registry did not come up"
}

cmd_build() {
    local rebuild=0 name sha start total_start only=""
    [ "${1:-}" = --rebuild ] && { rebuild=1; shift; }
    only="$*"
    ensure_registry
    sha="$(git -C "$REPO" rev-parse --short HEAD)"
    total_start=$(date +%s)
    mkdir -p "$STATE"
    for name in api platform admin web marketing; do
        if [ -n "$only" ] && [[ " $only " != *" $name "* ]]; then
            registry_has "$name" || die "raayti-$name:$TAG is missing — build it too"
            continue
        fi
        if [ $rebuild = 0 ] && registry_has "$name"; then
            echo "raayti-$name:$TAG already in the local registry (rehearsal.sh build --rebuild to rebuild)"
            continue
        fi
        wait_for_heavy_jobs
        say "building raayti-$name (one image at a time)"
        local args=(--build-arg "RAAYTI_VERSION=$sha")
        case "$name" in
            # NEXT_PUBLIC_ADMIN_ROOT is the admin host (dashboard.<d>/<slug>); admin.<d> and <slug>.admin.<d> 308 there.
            admin) args+=(--build-arg "NEXT_PUBLIC_API_BASE_URL=https://api.$DOMAIN" --build-arg "NEXT_PUBLIC_ADMIN_ROOT=dashboard.$DOMAIN"
                --build-arg "NEXT_PUBLIC_CONSOLE_URL=https://console.$DOMAIN") ;;
            platform) args+=(--build-arg "NEXT_PUBLIC_API_BASE_URL=https://api.$DOMAIN") ;;
            web) args+=(--build-arg "NEXT_PUBLIC_API_BASE_URL=https://api.$DOMAIN" --build-arg "NEXT_PUBLIC_SHOPS_ROOT=$SHOP_DOMAIN"
                --build-arg "NEXT_PUBLIC_SITE_URL=https://$SHOP_DOMAIN" --build-arg "NEXT_PUBLIC_MEDIA_URL=https://media.$DOMAIN"
                --build-arg "RAAYTI_TAG=$TAG-$sha") ;;
            marketing) args+=(--build-arg "NEXT_PUBLIC_SITE_URL=https://$DOMAIN" --build-arg "RAAYTI_TAG=$TAG-$sha") ;;
        esac
        start=$(date +%s)
        docker build --progress=plain -f "$REPO/apps/$name/Dockerfile" "${args[@]}" \
            --label "org.opencontainers.image.revision=$sha" \
            -t "127.0.0.1:$REG_HOST_PORT/raayti/raayti-$name:$TAG" "$REPO" >"$STATE/build-$name.log" 2>&1 ||
            { tail -40 "$STATE/build-$name.log"; die "build of $name failed (full log: $STATE/build-$name.log)"; }
        docker push -q "127.0.0.1:$REG_HOST_PORT/raayti/raayti-$name:$TAG" >/dev/null
        echo "built + pushed raayti-$name in $(($(date +%s) - start))s ($(docker image inspect -f '{{.Size}}' "127.0.0.1:$REG_HOST_PORT/raayti/raayti-$name:$TAG" | awk '{printf "%d MB", $1/1048576}'))"
    done
    echo "images ready in $(($(date +%s) - total_start))s"
}

cmd_up() {
    for name in api platform admin web marketing; do registry_has "$name" || die "raayti-$name:$TAG missing — run rehearsal.sh build first"; done
    ensure_registry
    mkdir -p "$STATE"
    [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N '' -C raayti-rehearsal -f "$KEY"
    if ! docker container inspect $P-mirror >/dev/null 2>&1; then
        docker run -d --name $P-mirror --network "$NET" -e REGISTRY_PROXY_REMOTEURL=https://registry-1.docker.io \
            -v $P-mirror-data:/var/lib/registry registry:2 >/dev/null
    fi
    docker start $P-mirror >/dev/null
    # A "mirror" that answers 200 + an HTML landing page for every path (the false-200 trap), and a
    # host that accepts TCP and then never speaks (the TLS-stall signature).
    docker container inspect $P-fakemirror >/dev/null 2>&1 ||
        docker run -d --name $P-fakemirror --network "$NET" caddy:2.11.9-alpine caddy respond --listen :80 \
            --header 'Content-Type: text/html' --body '<html><body>Welcome to our mirror</body></html>' >/dev/null
    docker container inspect $P-stall >/dev/null 2>&1 ||
        docker run -d --name $P-stall --network "$NET" redis:7-alpine nc -lk -p 443 -e sleep 600 >/dev/null
    # The recipient domain's "MX": a Mailpit the VPS's MTA delivers example.test to (MAIL_TRANSPORT_MAP,
    # by IP: the VPS's inner containers do not resolve this network's names). Its API is how the smoke
    # test reads what arrived, as a receiving server saw it.
    docker container inspect $MX >/dev/null 2>&1 ||
        docker run -d --name $MX --network "$NET" -p 127.0.0.1:14825:8025 axllent/mailpit:latest >/dev/null
    docker start $MX >/dev/null
    say "building the VPS image"
    docker build -q -t $P-vps:24.04 -f "$HERE/vps.Dockerfile" "$HERE" >/dev/null
    if ! docker container inspect "$VPS" >/dev/null 2>&1; then
        say "starting the VPS container"
        docker run -d --name "$VPS" --hostname raayti-staging-vps --privileged --cgroupns=private \
            --tmpfs /run --tmpfs /run/lock --memory 10g \
            -v $P-vps-docker:/var/lib/docker -v $P-vps-containerd:/var/lib/containerd \
            --network "$NET" -p 127.0.0.1:14080:80 -p 127.0.0.1:14443:443 -p 127.0.0.1:$SSH_PORT:22 \
            $P-vps:24.04 >/dev/null
    fi
    docker start "$VPS" >/dev/null
    docker cp "$KEY.pub" "$VPS:/root/.ssh/authorized_keys"
    docker exec "$VPS" chown root:root /root/.ssh/authorized_keys
    for _ in $(seq 1 30); do vps_ssh true 2>/dev/null && { echo "VPS reachable over ssh on 127.0.0.1:$SSH_PORT"; return 0; }; sleep 2; done
    die "VPS sshd did not come up (docker logs $VPS)"
}

# Runs the probe with the two bad hosts as explicit mirrors and asserts the content check and the
# timeout path both reject them, with the right notes.
cmd_probe_test() {
    say "probe test: false-200 mirror + TLS-stalling host must be rejected"
    local out
    out="$STATE/probe.json"
    remote probe --json --mirrors iran \
        --docker-hub-mirror http://$P-fakemirror --docker-hub-mirror https://$P-stall \
        --ubuntu-mirror http://$P-fakemirror/ubuntu \
        --probe-extra "blackhole=https://$P-stall/" >"$out" || true
    python3 - "$out" <<'PY'
import json, sys
data = json.loads(open(sys.argv[1]).read().strip().splitlines()[-1])
rows = data["rows"]
def row(pred):
    return [r for r in rows if pred(r)]
checks = [
    ("fake hub mirror rejected as false 200",
     row(lambda r: "fakemirror" in r["url"] and r["name"] == "dockerhub-mirror" and r["verdict"] == "fail" and "html" in r["content"])),
    ("fake apt mirror rejected as false 200",
     row(lambda r: "fakemirror" in r["url"] and r["name"] == "ubuntu-mirror" and r["verdict"] == "fail" and "html" in r["content"])),
    ("stalling host flagged as TLS stall after TCP connect",
     row(lambda r: r["name"] == "blackhole" and r["verdict"] == "fail" and "stalled on the TLS handshake" in r["note"])),
    ("no bad mirror chosen", [True] if "fakemirror" not in data["decisions"]["docker_hub"] and "stall" not in data["decisions"]["docker_hub"] and "fakemirror" not in data["decisions"]["ubuntu_apt"] else []),
]
bad = 0
for label, hit in checks:
    print(("PASS " if hit else "FAIL ") + label)
    bad += 0 if hit else 1
for r in rows:
    print(f'  {r["name"]:<26} {r["verdict"]:<5} http={r["http"]:<4} {r["ms"]:>6}ms {r["content"]:<28} {r["note"]}')
sys.exit(1 if bad else 0)
PY
}

mx_ip() { docker inspect -f "{{(index .NetworkSettings.Networks \"$NET\").IPAddress}}" $MX; }

cmd_bootstrap() {
    say "bootstrap over ssh (remote.sh → bootstrap.sh --yes --config rehearsal.env)"
    local start rc=0
    start=$(date +%s)
    mkdir -p "$STATE"
    {
        rc=0
        remote bootstrap --yes --json --config "$HERE/rehearsal.env" \
            --set "MAIL_TRANSPORT_MAP=$MAIL_TEST_DOMAIN=smtp:[$(mx_ip)]:1025" || rc=$?
        echo "$rc" >"$STATE/bootstrap.rc"
    } | tee "$STATE/bootstrap.out"
    rc="$(cat "$STATE/bootstrap.rc")"
    tail -n 1 "$STATE/bootstrap.out" >"$STATE/bootstrap.json"
    echo "bootstrap exited $rc after $(($(date +%s) - start))s"
    if [ "$rc" != 0 ]; then
        mkdir -p "$STATE/logs"
        docker cp "$VPS:/var/log/raayti/." "$STATE/logs/" 2>/dev/null || true
        echo "VPS logs copied to $STATE/logs (and deploy/.runs/127.0.0.1/)"
    fi
    return "$rc"
}

# The rehearsal blocks outbound port 25 on purpose (SMTP_PROBE_HOSTS points at a black-holed TEST-NET
# address) and has no PTR for its *.localhost names: the mail step must report both as warnings with a
# next action, and the bootstrap must still succeed.
cmd_mail_assert() {
    say "mail step: blocked port 25 and a missing PTR are warnings, not failures"
    python3 - "$STATE/bootstrap.json" <<'PY'
import json, sys
data = json.loads(open(sys.argv[1]).read().strip().splitlines()[-1])
mail = data.get("mail") or {}
actions = data.get("next_actions", [])
steps = {s["name"]: s for s in data.get("steps", [])}
records = {r["kind"]: r for r in mail.get("records", [])}
checks = [
    ("bootstrap succeeded (exit 0)", data["status"] == "ok" and data["exit_code"] == 0),
    ("mail step ran and passed", steps.get("mail", {}).get("status") == "ok"),
    ("port 25 reported blocked", mail.get("port25") == "blocked"),
    ("next action: open port 25 or set MAIL_RELAYHOST", any("outbound TCP 25 is blocked" in a and "MAIL_RELAYHOST" in a for a in actions)),
    ("next action: set the PTR in the host's panel", any(a.startswith("Mail PTR:") and "rDNS" in a for a in actions)),
    ("DKIM record listed with the public key", records.get("dkim", {}).get("expected", "").startswith("v=DKIM1; k=rsa; p=")),
    ("SPF / DMARC / A / PTR records listed", all(k in records for k in ("spf", "dmarc", "a", "ptr"))),
    ("the api is wired to the on-box MTA", mail.get("api_smtp_host") == "mail"),
]
bad = 0
for label, ok in checks:
    print(("PASS " if ok else "FAIL ") + label)
    bad += 0 if ok else 1
for r in mail.get("records", []):
    print(f'  {r["kind"]:<9} {r["status"]:<8} {r["type"]:<4} {r["name"]}')
sys.exit(1 if bad else 0)
PY
}

cmd_smoke() {
    "$HERE/smoke.sh"
}

cmd_down() {
    local purge=0 c
    [ "${1:-}" = --purge ] && purge=1
    say "tearing down the rehearsal"
    for c in $(docker ps -a --format '{{.Names}}' | grep -E "^$P-" || true); do
        if [ $purge = 0 ] && { [ "$c" = $P-registry ] || [ "$c" = $P-mirror ]; }; then continue; fi
        docker rm -f "$c" >/dev/null && echo "removed container $c"
    done
    docker volume rm $P-vps-docker $P-vps-containerd >/dev/null 2>&1 && echo "removed VPS volumes" || true
    if [ $purge = 1 ]; then
        docker volume rm $P-registry-data $P-mirror-data >/dev/null 2>&1 && echo "removed registry + mirror volumes" || true
        docker network rm "$NET" >/dev/null 2>&1 || true
        docker image rm $P-vps:24.04 >/dev/null 2>&1 || true
        docker images --format '{{.Repository}}:{{.Tag}}' | grep "^127.0.0.1:$REG_HOST_PORT/raayti/" | xargs -r docker image rm >/dev/null 2>&1 || true
        echo "purged"
    else
        docker stop $P-registry $P-mirror >/dev/null 2>&1 || true
        echo "kept (stopped): $P-registry + $P-mirror containers and their volumes $P-registry-data / $P-mirror-data,"
        echo "the built images, and the network $NET. Remove everything: rehearsal.sh down --purge"
    fi
}

cmd_all() {
    local t0 rc=0
    t0=$(date +%s)
    "$HERE/edge-layouts.sh" || rc=1
    "$HERE/deploy-rollback.sh" || rc=1
    cmd_build
    cmd_up
    cmd_probe_test || rc=1
    cmd_bootstrap || { cmd_down; die "bootstrap failed — logs in $STATE/logs and deploy/.runs/"; }
    cmd_mail_assert || rc=1
    say "second run must converge without changes (idempotency)"
    remote bootstrap --yes --config "$HERE/rehearsal.env" || { cmd_down; die "the re-run failed"; }
    remote status || true
    cmd_smoke || rc=1
    [ "${KEEP:-0}" = 1 ] || cmd_down
    echo "rehearsal finished in $(($(date +%s) - t0))s, result: $([ $rc = 0 ] && echo PASS || echo FAIL)"
    return $rc
}

case "${1:-all}" in
    all) shift || true; cmd_all "$@" ;;
    build) shift; cmd_build "$@" ;;
    up) cmd_up ;;
    probe-test) cmd_probe_test ;;
    bootstrap) cmd_bootstrap ;;
    mail-assert) cmd_mail_assert ;;
    smoke) cmd_smoke ;;
    edge-layouts) shift; "$HERE/edge-layouts.sh" "$@" ;;
    deploy-rollback) "$HERE/deploy-rollback.sh" ;;
    ssh) shift; vps_ssh -t "$@" ;;
    remote) shift; remote "$@" ;;
    down) shift; cmd_down "$@" ;;
    -h | --help) sed -n '2,22p' "$0" ;;
    *) die "unknown command $1 (see --help)" ;;
esac
