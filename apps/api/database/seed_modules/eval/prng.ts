/**
 * The eval fixtures' deterministic random source (`docs/mcp.md` §8.1, "fixed PRNG seed"): mulberry32
 * over a 32-bit seed. The same seed yields the same shop on every machine; only the dates move, because
 * they are laid out relative to the real "now" at seed time.
 */
export class Prng {
    private state: number;

    constructor(seed: number) {
        this.state = seed >>> 0;
    }

    /** A float in [0, 1). */
    next(): number {
        this.state = (this.state + 0x6d2b79f5) >>> 0;
        let t = this.state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    /** An integer in [min, max], both included. */
    int(min: number, max: number): number {
        return min + Math.floor(this.next() * (max - min + 1));
    }

    /** True with probability `p`. */
    chance(p: number): boolean {
        return this.next() < p;
    }

    /** One element of a non-empty list. */
    pick<T>(items: readonly T[]): T {
        return items[Math.floor(this.next() * items.length)] as T;
    }

    /** One value by weight. */
    weighted<T>(items: ReadonlyArray<{ value: T; weight: number }>): T {
        const total = items.reduce((sum, item) => sum + item.weight, 0);
        let roll = this.next() * total;
        for (const item of items) {
            roll -= item.weight;
            if (roll < 0) return item.value;
        }
        return items[items.length - 1]!.value;
    }

    /** A string of `length` decimal digits. */
    digits(length: number): string {
        let out = "";
        for (let i = 0; i < length; i += 1) out += String(this.int(0, 9));
        return out;
    }
}
