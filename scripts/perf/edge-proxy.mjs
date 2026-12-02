#!/usr/bin/env node
/**
 * Edge emulator: a reverse proxy that compresses the way the production edge does
 * (`deploy/caddy/Caddyfile`, its two `encode` blocks), so lab numbers taken against `next start` stay
 * real once the apps stop compressing themselves (plan item D4, `compress: false`).
 *
 *   node scripts/perf/edge-proxy.mjs --listen 14502 --upstream 14552 [--host 127.0.0.1] [--no-compress]
 *
 * What it copies from Caddy's `reverse_proxy` + `encode`:
 * - The request goes upstream unchanged (the `Host` header included), plus `X-Forwarded-For`,
 *   `X-Forwarded-Proto` and `X-Forwarded-Host`, over pooled keep-alive connections.
 * - A response the upstream already encoded passes through untouched (that is today's state: Next
 *   gzips on its own event loop, and the edge cannot recompress it).
 * - Otherwise a compressible response (`text/*`, JSON, JavaScript, XML, SVG, WASM, …) of at least
 *   512 bytes is encoded with zstd when the browser accepts it, else gzip, else sent as is; each
 *   upstream chunk is flushed through the encoder at once, so a streamed shell still reaches the
 *   browser chunk by chunk. `Content-Length` is dropped and `Vary: Accept-Encoding` added.
 * - Server-sent events and `HEAD` / 204 / 304 responses are never encoded.
 *
 * Node built-ins only (zstd is in `node:zlib` since Node 22.15 / 23.8). Prints `edge ready` once
 * listening; stops on SIGTERM / SIGINT.
 */
import http from "node:http";
import zlib from "node:zlib";

import { parseArgs } from "./lib.mjs";

const args = parseArgs();
const listen = Number(args.listen);
const upstreamPort = Number(args.upstream);
const host = String(args.host ?? "127.0.0.1");
const compress = !args["no-compress"];
if (!listen || !upstreamPort) {
    console.error("usage: edge-proxy.mjs --listen <port> --upstream <port> [--host 127.0.0.1] [--no-compress]");
    process.exit(2);
}

/** Caddy's default `encode` match list (`encode.DefaultMatcher`): what it compresses when no matcher is given. */
const COMPRESSIBLE = [
    /^text\//,
    /^application\/(?:.+\+)?json\b/,
    /^application\/(?:x-)?javascript\b/,
    /^application\/(?:.+\+)?xml\b/,
    /^application\/wasm\b/,
    /^application\/x-ndjson\b/,
    /^image\/svg\+xml\b/,
    /^font\//,
    /^image\/(?:x-icon|vnd\.microsoft\.icon|bmp|tiff)\b/,
];
/** Caddy's `minimum_length` default. */
const MIN_LENGTH = 512;

const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });

/** `zstd` before `gzip` (Caddy prefers the order of the `encode` directive), honouring `q=0`. */
function pickEncoding(acceptEncoding) {
    const accepted = new Map();
    for (const part of String(acceptEncoding ?? "").split(",")) {
        const [name, ...params] = part.trim().toLowerCase().split(";");
        if (!name) continue;
        const q = params.map((p) => /^\s*q=([\d.]+)/.exec(p)?.[1]).find(Boolean);
        accepted.set(name, q === undefined ? 1 : Number(q));
    }
    const ok = (name) => (accepted.get(name) ?? accepted.get("*") ?? 0) > 0;
    if (ok("zstd") && typeof zlib.createZstdCompress === "function") return "zstd";
    if (ok("gzip")) return "gzip";
    return null;
}

function shouldEncode(req, res) {
    if (!compress || req.method === "HEAD") return false;
    if (res.statusCode === 204 || res.statusCode === 304 || res.statusCode < 200) return false;
    if (res.headers["content-encoding"]) return false;
    const type = String(res.headers["content-type"] ?? "").toLowerCase();
    if (type.startsWith("text/event-stream")) return false;
    if (!COMPRESSIBLE.some((re) => re.test(type))) return false;
    const length = res.headers["content-length"];
    if (length !== undefined && Number(length) < MIN_LENGTH) return false;
    return true;
}

/**
 * The Caddyfile's two `encode` blocks. Hashed build assets (`/_next/static/*`) get `zstd best` and
 * `gzip 6`; reference zstd level 7 matches the size Caddy's `best` encoder writes for these chunks
 * within 1% (storefront chunks: Caddy 1,471 KB, level 7 1,461 KB). Everything else gets Caddy's
 * defaults: zstd "default" (level 3) and gzip level 5.
 */
function encoder(encoding, url) {
    const immutable = url.startsWith("/_next/static/");
    if (encoding === "zstd")
        return zlib.createZstdCompress({ params: { [zlib.constants.ZSTD_c_compressionLevel]: immutable ? 7 : 3 } });
    return zlib.createGzip({ level: immutable ? 6 : 5 });
}

const server = http.createServer((req, res) => {
    const forwarded = req.headers["x-forwarded-for"];
    const client = req.socket.remoteAddress ?? "127.0.0.1";
    const headers = {
        ...req.headers,
        "x-forwarded-for": forwarded ? `${forwarded}, ${client}` : client,
        "x-forwarded-proto": "http",
        "x-forwarded-host": req.headers.host ?? "",
    };
    const upstream = http.request({ host, port: upstreamPort, method: req.method, path: req.url, headers, agent }, (up) => {
        const encoding = shouldEncode(req, up) ? pickEncoding(req.headers["accept-encoding"]) : null;
        const outHeaders = { ...up.headers };
        if (!encoding) {
            res.writeHead(up.statusCode ?? 502, up.statusMessage, outHeaders);
            up.pipe(res);
            return;
        }
        delete outHeaders["content-length"];
        outHeaders["content-encoding"] = encoding;
        const vary = String(outHeaders.vary ?? "");
        if (!/accept-encoding/i.test(vary)) outHeaders.vary = vary ? `${vary}, Accept-Encoding` : "Accept-Encoding";
        res.writeHead(up.statusCode ?? 502, up.statusMessage, outHeaders);
        const enc = encoder(encoding, req.url ?? "/");
        enc.on("data", (chunk) => res.write(chunk));
        enc.on("end", () => res.end());
        enc.on("error", () => res.destroy());
        up.on("data", (chunk) => {
            enc.write(chunk);
            /** Flush per upstream chunk, so a streamed RSC / HTML shell is not held back by the encoder. */
            enc.flush();
        });
        up.on("end", () => enc.end());
        up.on("error", () => enc.destroy());
    });
    upstream.on("error", (error) => {
        if (!res.headersSent) {
            res.writeHead(502, { "content-type": "text/plain" });
            res.end(`edge-proxy: upstream ${host}:${upstreamPort} failed: ${error.message}`);
        } else res.destroy();
    });
    req.on("aborted", () => upstream.destroy());
    req.pipe(upstream);
});
/** Caddy keeps client connections open; the browser decides. */
server.keepAliveTimeout = 120_000;
/** No host: dual-stack, like `next start`, since `*.localhost` may resolve to `::1` first. */
server.listen(listen, () => {
    console.log(`edge ready on :${listen} → ${host}:${upstreamPort} (compress ${compress ? "zstd, gzip" : "off"})`);
});
const stop = () => {
    server.close();
    agent.destroy();
    process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
