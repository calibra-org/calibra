import { isIPv4, isIPv6 } from "node:net";

/** The eight 16-bit groups of an IPv6 address, or `null` when it does not parse. */
function ipv6Groups(address: string): number[] | null {
    let text = address.split("%")[0]!.toLowerCase();
    let tail: number[] = [];
    const lastColon = text.lastIndexOf(":");
    const maybeV4 = text.slice(lastColon + 1);
    if (isIPv4(maybeV4)) {
        const [a, b, c, d] = maybeV4.split(".").map(Number) as [number, number, number, number];
        tail = [(a << 8) | b, (c << 8) | d];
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
    if (tail.length === 2) groups.splice(6, 2, ...tail);
    return groups.every((group) => Number.isInteger(group) && group >= 0 && group <= 0xffff) ? groups : null;
}

/**
 * The limiter subject of a client address (`docs/mcp.md` §7.5): an IPv4 address as is, an IPv6
 * address by its /64 (one subscriber usually holds a whole /64, so per-address keys would be free to
 * rotate). IPv4-mapped IPv6 is unwrapped. Anything unparsable is used verbatim.
 */
export function ipBucket(address: string | null | undefined): string {
    if (!address) return "unknown";
    const mapped = address.toLowerCase().startsWith("::ffff:") ? address.slice("::ffff:".length) : address;
    if (isIPv4(mapped)) return mapped;
    if (!isIPv6(address)) return address;
    const groups = ipv6Groups(address);
    if (groups === null) return address;
    return `${groups
        .slice(0, 4)
        .map((group) => group.toString(16))
        .join(":")}::/64`;
}
