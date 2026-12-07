import { test } from "@japa/runner";

import { isPublicAddress } from "#services/net/public_address";
import {
    parseSafeUrl,
    SafeFetchError,
    safeFetch,
    type SafeFetchResponse,
    setSafeFetchResolver,
    setSafeFetchTransport,
} from "#services/net/safe_fetch";

const REFUSED_V4 = [
    "0.0.0.0",
    "0.1.2.3",
    "10.0.0.1",
    "10.255.255.255",
    "100.64.0.1",
    "100.127.255.254",
    "127.0.0.1",
    "127.10.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.8",
    "192.0.2.1",
    "192.88.99.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.19.255.255",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "239.255.255.250",
    "240.0.0.1",
    "255.255.255.255",
];

const REFUSED_V6 = ["::", "::1", "100::1", "2001:db8::1", "fc00::1", "fd12:3456::1", "fe80::1", "febf::1", "fec0::1", "ff02::1"];

/** A private IPv4 address hidden in every IPv6 form that embeds one (§7.5). */
const EMBEDDED_PRIVATE = {
    "IPv4-mapped": "::ffff:10.0.0.1",
    "IPv4-mapped (hex)": "::ffff:a00:1",
    "IPv4-compatible": "::10.0.0.1",
    "NAT64 well-known": "64:ff9b::a00:1",
    "NAT64 local-use": "64:ff9b:1:a00:1::",
    "6to4": "2002:a00:1::1",
    "Teredo server": "2001:0:a00:1::1",
    "Teredo client": "2001:0:808:808:0:0:f5ff:fffe",
    "IPv4-mapped loopback": "::ffff:127.0.0.1",
    "6to4 metadata": "2002:a9fe:a9fe::1",
};

const PUBLIC = [
    "93.184.216.34",
    "8.8.8.8",
    "1.1.1.1",
    "2606:4700:4700::1111",
    "2a00:1450:4001:80b::200e",
    "::ffff:8.8.8.8",
    "2002:808:808::1",
];

test.group("net / public address (SSRF)", () => {
    test("refuses every special-purpose IPv4 range ({$self})")
        .with(REFUSED_V4)
        .run(({ assert }, address) => {
            assert.isFalse(isPublicAddress(address), address);
        });

    test("refuses every special-purpose IPv6 range ({$self})")
        .with(REFUSED_V6)
        .run(({ assert }, address) => {
            assert.isFalse(isPublicAddress(address), address);
        });

    test("refuses a private IPv4 hidden in an IPv6 embedding ({$self.form})")
        .with(Object.entries(EMBEDDED_PRIVATE).map(([form, address]) => ({ form, address })))
        .run(({ assert }, { address }) => {
            assert.isFalse(isPublicAddress(address), address);
        });

    test("allows public addresses, including a public IPv4 in an embedding", ({ assert }) => {
        for (const address of PUBLIC) assert.isTrue(isPublicAddress(address), address);
    });

    test("refuses what is not an address", ({ assert }) => {
        for (const value of ["", "example.com", "999.1.1.1", null, undefined]) assert.isFalse(isPublicAddress(value as string));
    });
});

async function failure(promise: Promise<unknown>): Promise<string | null> {
    try {
        await promise;
        return null;
    } catch (error) {
        return error instanceof SafeFetchError ? error.reason : `unexpected: ${String(error)}`;
    }
}

test.group("net / safe fetch", (group) => {
    group.each.teardown(() => {
        setSafeFetchResolver(null);
        setSafeFetchTransport(null);
    });

    test("only https on 443, without userinfo", ({ assert }) => {
        assert.equal(parseSafeUrl("https://example.com/a").hostname, "example.com");
        assert.equal(parseSafeUrl("https://example.com:443/a").hostname, "example.com");
        const reason = (raw: string) => {
            try {
                parseSafeUrl(raw);
                return null;
            } catch (error) {
                return (error as SafeFetchError).reason;
            }
        };
        assert.equal(reason("http://example.com/a"), "scheme");
        assert.equal(reason("https://example.com:8443/a"), "port");
        assert.equal(reason("https://example.com:80/a"), "port");
        assert.equal(reason("https://user:pass@example.com/a"), "userinfo");
        assert.equal(reason("not a url"), "invalid_url");
    });

    test("refuses a host that resolves to a private address, and an IP literal", async ({ assert }) => {
        let dialed = 0;
        setSafeFetchTransport(async () => {
            dialed += 1;
            return { status: 200, headers: {}, body: Buffer.from("{}") };
        });
        setSafeFetchResolver(async () => ["93.184.216.34", "10.0.0.5"]);
        assert.equal(await failure(safeFetch("https://mixed.example/doc", { maxBytes: 100 })), "address");
        setSafeFetchResolver(async () => ["::ffff:169.254.169.254"]);
        assert.equal(await failure(safeFetch("https://mapped.example/doc", { maxBytes: 100 })), "address");
        assert.equal(await failure(safeFetch("https://127.0.0.1/doc", { maxBytes: 100 })), "address");
        assert.equal(await failure(safeFetch("https://[::1]/doc", { maxBytes: 100 })), "address");
        setSafeFetchResolver(async () => []);
        assert.equal(await failure(safeFetch("https://nowhere.example/doc", { maxBytes: 100 })), "dns");
        assert.equal(dialed, 0, "nothing was dialed");
    });

    test("dials the checked address, refuses redirects and oversize bodies", async ({ assert }) => {
        const seen: string[] = [];
        setSafeFetchResolver(async () => ["93.184.216.34"]);
        setSafeFetchTransport(async (input): Promise<SafeFetchResponse> => {
            seen.push(input.address);
            if (input.url.pathname === "/moved")
                return { status: 302, headers: { location: "https://10.0.0.1/" }, body: Buffer.alloc(0) };
            if (input.url.pathname === "/big") return { status: 200, headers: {}, body: Buffer.alloc(200) };
            return { status: 200, headers: { "content-type": "application/json" }, body: Buffer.from("{}") };
        });
        const ok = await safeFetch("https://public.example/doc", { maxBytes: 100 });
        assert.equal(ok.status, 200);
        assert.deepEqual(seen, ["93.184.216.34"]);
        assert.equal(await failure(safeFetch("https://public.example/moved", { maxBytes: 100 })), "redirect");
        assert.equal(await failure(safeFetch("https://public.example/big", { maxBytes: 100 })), "too_large");
    });
});
