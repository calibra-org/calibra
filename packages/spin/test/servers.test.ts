import { describe, expect, it } from "vitest";

import { NEXT_DEV_SERVICES, stopGraceMs } from "../src/core/host-process";
import { NEXT_DEV_HEAP_MB, QUEUE_WORKER_QUEUES, nextDevEnv, nextDevNodeOptions, queueWorkerArgs } from "../src/core/servers";

describe("queueWorkerArgs", () => {
    it("consumes the default queue alongside imports, exports and messages", () => {
        expect(QUEUE_WORKER_QUEUES).toEqual(["default", "imports", "exports", "messages"]);
        expect(queueWorkerArgs()).toEqual([
            "--filter",
            "@raayti/api",
            "exec",
            "node",
            "ace",
            "queue:work",
            "--queue=default,imports,exports,messages",
        ]);
    });
});

describe("nextDevNodeOptions", () => {
    it("caps the heap when the caller sets nothing", () => {
        expect(NEXT_DEV_HEAP_MB).toBe(4096);
        expect(nextDevNodeOptions({})).toBe("--max-old-space-size=4096");
    });

    it("keeps the caller's other options and appends the cap", () => {
        expect(nextDevNodeOptions({ NODE_OPTIONS: " --enable-source-maps " })).toBe(
            "--enable-source-maps --max-old-space-size=4096",
        );
    });

    it("leaves an explicit heap size alone, in either spelling", () => {
        expect(nextDevNodeOptions({ NODE_OPTIONS: "--max-old-space-size=8192" })).toBe("--max-old-space-size=8192");
        expect(nextDevNodeOptions({ NODE_OPTIONS: "--max_old_space_size=2048" })).toBe("--max_old_space_size=2048");
    });

    it("takes the default from SPIN_NEXT_DEV_HEAP_MB and ignores a bad value", () => {
        expect(nextDevNodeOptions({ SPIN_NEXT_DEV_HEAP_MB: "6144" })).toBe("--max-old-space-size=6144");
        expect(nextDevNodeOptions({ SPIN_NEXT_DEV_HEAP_MB: "lots" })).toBe("--max-old-space-size=4096");
        expect(nextDevNodeOptions({ SPIN_NEXT_DEV_HEAP_MB: "0" })).toBe("--max-old-space-size=4096");
    });
});

describe("nextDevEnv", () => {
    it("caps the heap and makes next dev persist Turbopack's cache when it stops", () => {
        expect(nextDevEnv({})).toEqual({
            NODE_OPTIONS: "--max-old-space-size=4096",
            __NEXT_DEV_WAIT_FOR_TURBOPACK_SHUTDOWN: "1",
        });
    });
});

describe("stopGraceMs", () => {
    it("gives the next dev servers time to persist their cache, and everything else 5 s", () => {
        expect([...NEXT_DEV_SERVICES].sort()).toEqual(["admin", "marketing", "platform", "web"]);
        for (const service of NEXT_DEV_SERVICES) expect(stopGraceMs(service)).toBe(30_000);
        for (const service of ["api", "queue", "agent"]) expect(stopGraceMs(service)).toBe(5_000);
    });
});
