import dns, { type LookupAddress, type LookupOptions } from "node:dns";

/**
 * Sends every `*.localhost` name to the IPv4 loopback in the Node process, as Chromium already
 * does (RFC 6761 §6.3). A spin serves its apps at names like `api.<slug>.raayti.localhost`, which
 * the browser reaches but Node's resolver (glibc, without `nss-myhostname`) cannot look up, so a
 * spec's `request` calls to the API, Mailpit or an old per-shop host would fail with `ENOTFOUND`.
 * The TLS server name still comes from the URL, so the spin's edge picks the right certificate.
 * A copy of `apps/admin/tests/e2e/localhost-loopback.ts` (`docs/mcp.md` §8.3); the eval runner
 * imports it first, so the MCP client reaches `mcp.<slug>.raayti.localhost`.
 */

const LOOPBACK = "127.0.0.1";

function isLocalhostName(hostname: string): boolean {
    const name = hostname.toLowerCase().replace(/\.$/, "");
    return name === "localhost" || name.endsWith(".localhost");
}

/** IPv4 only: the spin's edge and dev servers listen on 127.0.0.1. */
function loopbackFor(family: unknown): LookupAddress | null {
    return family === 6 || family === "IPv6" ? null : { address: LOOPBACK, family: 4 };
}

function notFound(hostname: string): NodeJS.ErrnoException {
    return Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: "ENOTFOUND", hostname });
}

const lookupPromise = dns.promises.lookup.bind(dns.promises);
dns.promises.lookup = (async (hostname: string, options?: number | LookupOptions) => {
    if (!isLocalhostName(hostname)) return lookupPromise(hostname, options as LookupOptions);
    const opts = typeof options === "number" ? { family: options } : (options ?? {});
    const address = loopbackFor(opts.family);
    if (address === null) throw notFound(hostname);
    return opts.all ? [address] : address;
}) as typeof dns.promises.lookup;

const lookupCallback = dns.lookup.bind(dns);
dns.lookup = ((hostname: string, options: unknown, callback?: unknown) => {
    const done = (typeof options === "function" ? options : callback) as (
        error: NodeJS.ErrnoException | null,
        address?: string | LookupAddress[],
        family?: number,
    ) => void;
    if (!isLocalhostName(hostname)) return (lookupCallback as (...args: unknown[]) => void)(hostname, options, callback);
    const opts = (
        typeof options === "number" ? { family: options } : typeof options === "object" && options ? options : {}
    ) as LookupOptions;
    const address = loopbackFor(opts.family);
    process.nextTick(() => {
        if (address === null) done(notFound(hostname));
        else if (opts.all) done(null, [address]);
        else done(null, address.address, address.family);
    });
}) as typeof dns.lookup;
