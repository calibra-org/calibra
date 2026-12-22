// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("#/lib/queries/api-client", () => ({ getActiveShop: () => "volta" }));

class FakeEventSource extends EventTarget {
    static all: FakeEventSource[] = [];
    closed = false;
    constructor(readonly url: string) {
        super();
        FakeEventSource.all.push(this);
    }
    close() {
        this.closed = true;
    }
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const latest = () => FakeEventSource.all.at(-1)!;
const posts: string[] = [];

describe("live updates", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.resetModules();
        FakeEventSource.all = [];
        posts.length = 0;
        vi.stubGlobal("EventSource", FakeEventSource);
        vi.stubGlobal("fetch", async (input: Request | string) => {
            posts.push(typeof input === "string" ? input : input.url);
            return new Response(null, { status: 204 });
        });
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("comes back after the server closes it, subscribes again and says something may have been missed", async () => {
        const { listen } = await import("#/lib/transmit");
        const up = vi.fn();
        const down = vi.fn();
        const stop = listen("notifications/1/2", { onMessage: () => {}, onUp: up, onDown: down });
        latest().dispatchEvent(new Event("open"));
        await flush();
        expect(up).toHaveBeenLastCalledWith(false);
        expect(posts.filter((url) => url.endsWith("/subscribe"))).toHaveLength(1);

        latest().dispatchEvent(new Event("error"));
        expect(down).toHaveBeenCalledTimes(1);
        expect(latest().closed).toBe(true);
        await vi.advanceTimersByTimeAsync(1_500);
        expect(FakeEventSource.all).toHaveLength(2);
        latest().dispatchEvent(new Event("open"));
        await flush();
        expect(up).toHaveBeenLastCalledWith(true);
        expect(posts.filter((url) => url.endsWith("/subscribe"))).toHaveLength(2);
        stop();
    });

    it("tries again more and more slowly, and at once when the network returns", async () => {
        const { listen } = await import("#/lib/transmit");
        listen("a", { onMessage: () => {} });
        for (let i = 0; i < 6; i += 1) {
            latest().dispatchEvent(new Event("error"));
            await vi.advanceTimersByTimeAsync(80_000);
        }
        const before = FakeEventSource.all.length;
        latest().dispatchEvent(new Event("error"));
        await vi.advanceTimersByTimeAsync(20_000);
        expect(FakeEventSource.all).toHaveLength(before);
        window.dispatchEvent(new Event("online"));
        expect(FakeEventSource.all).toHaveLength(before + 1);
    });

    it("shares one subscription between listeners and keeps it over a remount", async () => {
        const { listen } = await import("#/lib/transmit");
        const first = listen("a", { onMessage: () => {} });
        latest().dispatchEvent(new Event("open"));
        await flush();
        first();
        listen("a", { onMessage: () => {} });
        await vi.advanceTimersByTimeAsync(5_000);
        expect(posts.filter((url) => url.endsWith("/subscribe"))).toHaveLength(1);
        expect(posts.filter((url) => url.endsWith("/unsubscribe"))).toHaveLength(0);
    });
});
