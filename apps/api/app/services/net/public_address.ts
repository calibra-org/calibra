import { BlockList, isIPv4, isIPv6 } from "node:net";

/**
 * Whether an address is a routable public unicast address, the only kind a server-side fetch may
 * dial (`docs/mcp.md` §4.1.6: CIMD documents, media URL import). Everything a request forger could
 * aim at inside the network or at a special-purpose range is refused, and an IPv6 address that
 * carries an IPv4 address is judged by that IPv4 address too.
 *
 * Kept separate from `internal_network_middleware` on purpose: that list answers "is this peer one of
 * our containers" (private ranges only); this one answers "may we connect there" and refuses far more.
 */

const REFUSED_V4 = new BlockList();
for (const [network, bits] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
] as const) {
    REFUSED_V4.addSubnet(network, bits, "ipv4");
}
REFUSED_V4.addAddress("255.255.255.255", "ipv4");

const REFUSED_V6 = new BlockList();
for (const [network, bits] of [
    ["::", 128],
    ["::1", 128],
    ["100::", 64],
    ["2001:db8::", 32],
    ["fc00::", 7],
    ["fe80::", 10],
    ["fec0::", 10],
    ["ff00::", 8],
] as const) {
    REFUSED_V6.addSubnet(network, bits, "ipv6");
}

/** The sixteen bytes of an IPv6 address, or `null` when it does not parse. */
export function ipv6Bytes(address: string): number[] | null {
    let text = address.split("%")[0]!.toLowerCase();
    if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
    if (!isIPv6(text)) return null;
    let tail: number[] = [];
    const lastColon = text.lastIndexOf(":");
    const maybeV4 = text.slice(lastColon + 1);
    if (isIPv4(maybeV4)) {
        tail = maybeV4.split(".").map(Number);
        text = `${text.slice(0, lastColon + 1)}0:0`;
    }
    const halves = text.split("::");
    if (halves.length > 2) return null;
    const parse = (part: string) => (part === "" ? [] : part.split(":").map((group) => Number.parseInt(group, 16)));
    const head = parse(halves[0]!);
    const rest = halves.length === 2 ? parse(halves[1]!) : [];
    const fill = 8 - head.length - rest.length;
    if (fill < 0 || (halves.length === 1 && fill !== 0)) return null;
    const groups = [...head, ...Array<number>(fill).fill(0), ...rest];
    if (groups.some((group) => !Number.isInteger(group) || group < 0 || group > 0xffff)) return null;
    const bytes = groups.flatMap((group) => [group >> 8, group & 0xff]);
    if (tail.length === 4) bytes.splice(12, 4, ...tail);
    return bytes;
}

function v4(bytes: readonly number[]): string {
    return bytes.join(".");
}

function startsWith(bytes: readonly number[], prefix: readonly number[]): boolean {
    return prefix.every((value, index) => bytes[index] === value);
}

/**
 * The IPv4 addresses an IPv6 address embeds (`docs/mcp.md` §4.1.6): IPv4-mapped `::ffff:0:0/96`,
 * IPv4-compatible `::/96`, NAT64 `64:ff9b::/96` and the local-use `64:ff9b:1::/48` (RFC 6052 /48
 * layout, which skips the "u" octet), 6to4 `2002::/16`, and Teredo `2001::/32` (the server address and
 * the de-obfuscated client address).
 */
export function embeddedIPv4(bytes: readonly number[]): string[] {
    const zeros = (count: number) => bytes.slice(0, count).every((byte) => byte === 0);
    if (zeros(10) && bytes[10] === 0xff && bytes[11] === 0xff) return [v4(bytes.slice(12))];
    if (zeros(12)) return [v4(bytes.slice(12))];
    if (startsWith(bytes, [0x00, 0x64, 0xff, 0x9b]) && bytes.slice(4, 12).every((byte) => byte === 0)) {
        return [v4(bytes.slice(12))];
    }
    if (startsWith(bytes, [0x00, 0x64, 0xff, 0x9b, 0x00, 0x01])) {
        return [v4([bytes[6]!, bytes[7]!, bytes[9]!, bytes[10]!])];
    }
    if (startsWith(bytes, [0x20, 0x02])) return [v4(bytes.slice(2, 6))];
    if (startsWith(bytes, [0x20, 0x01, 0x00, 0x00])) {
        return [v4(bytes.slice(4, 8)), v4(bytes.slice(12, 16).map((byte) => byte ^ 0xff))];
    }
    return [];
}

function publicV4(address: string): boolean {
    return !REFUSED_V4.check(address, "ipv4");
}

/** Whether `address` (IPv4, or IPv6 with or without brackets) is public and safe to dial. */
export function isPublicAddress(address: string | null | undefined): boolean {
    if (!address) return false;
    if (isIPv4(address)) return publicV4(address);
    const bytes = ipv6Bytes(address);
    if (bytes === null) return false;
    const plain = address.split("%")[0]!.replace(/^\[|\]$/g, "");
    if (REFUSED_V6.check(plain, "ipv6")) return false;
    return embeddedIPv4(bytes).every(publicV4);
}
