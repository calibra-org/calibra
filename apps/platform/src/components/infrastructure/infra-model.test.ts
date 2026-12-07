import { describe, expect, it } from "vitest";

import { containerStatus, containerSummary, exitCode } from "./containers";
import { formatDuration, infraFormatters, parseImage, shortDigest } from "./format";
import { queuesOf, workerReport } from "./workers";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();
const MAIN = "default,imports,exports,messages";

describe("parseImage", () => {
    it("reads a digest-only image as a digest, not as image `sha256` with a tag", () => {
        const hash = "e147c78a1657".padEnd(64, "0");
        expect(parseImage("sha256", hash)).toEqual({
            name: null,
            repository: null,
            tag: null,
            digest: `sha256:${hash}`,
            full: `sha256:${hash}`,
        });
        expect(shortDigest(`sha256:${hash}`)).toBe("sha256:e147c78a1657");
    });

    it("shows the last path segment and the tag; a long hash tag is shortened for display only", () => {
        expect(parseImage("redis", "7-alpine")).toMatchObject({ name: "redis", tag: "7-alpine", full: "redis:7-alpine" });
        const sha = "a".repeat(40);
        expect(parseImage("ghcr.io/org/raayti-api", sha)).toMatchObject({
            name: "raayti-api",
            tag: "aaaaaaaaaaaa",
            full: `ghcr.io/org/raayti-api:${sha}`,
        });
        expect(parseImage("postgres", null)).toMatchObject({ name: "postgres", tag: null, full: "postgres" });
    });
});

describe("durations", () => {
    it("prints compact Latin units in English and keeps the Persian form for the shop page", () => {
        expect(formatDuration(2 * 3600 + 36 * 60 + 5, "en")).toBe("2h 36m");
        expect(formatDuration(45, "en")).toBe("45s");
        expect(formatDuration(3 * 86_400 + 3600, "en", 1)).toBe("3d");
        expect(formatDuration(2 * 3600 + 36 * 60, "fa")).toBe("۲ ساعت و ۳۶ دقیقه");
    });

    it("bound formatters are null-safe and pair used / limit", () => {
        const f = infraFormatters("en");
        expect(f.bytes(null)).toBe("—");
        expect(f.bytesOf(67_000_000, 4_100_000_000)).toBe("67 MB / 4.1 GB");
        expect(f.bytesOf(67_000_000, null)).toBe("67 MB");
        expect(f.percent(0.009, 1)).toBe("0.9%");
        expect(f.ago(ago(150), NOW)).toBe("2m 30s ago");
    });
});

describe("containerStatus", () => {
    it("ranks unhealthy, restarting and non-zero exits as problems, a clean exit as neutral", () => {
        expect(containerStatus({ state: "running", health: "unhealthy", status: "Up 2 hours (unhealthy)" })).toMatchObject({
            level: "critical",
            rank: 0,
        });
        expect(containerStatus({ state: "restarting", health: null, status: "Restarting (1)" }).level).toBe("critical");
        expect(containerStatus({ state: "exited", health: "unhealthy", status: "Exited (0) 2 hours ago" })).toMatchObject({
            level: "unknown",
            word: "exitedCode",
            code: 0,
            bucket: "exited",
        });
        expect(containerStatus({ state: "exited", health: null, status: "Exited (137) 5 minutes ago" })).toMatchObject({
            level: "critical",
            code: 137,
            bucket: "failed",
        });
        expect(containerStatus({ state: "running", health: "healthy", status: "Up 3 days (healthy)" }).level).toBe("ok");
    });

    it("parses Docker's exit code and summarizes worst first", () => {
        expect(exitCode("Exited (2) 1 second ago")).toBe(2);
        expect(exitCode("Up 3 hours")).toBeNull();
        const base = { id: "x", name: "x", service: null, image: "i", tag: null, revision: null, started_at: null };
        const metrics = {
            uptime_seconds: null,
            restarts: 0,
            cpu_ratio: null,
            memory_used_bytes: null,
            memory_limit_bytes: null,
            network_rx_bytes: null,
            network_tx_bytes: null,
        };
        const summary = containerSummary([
            { ...base, ...metrics, state: "running", health: "healthy", status: "Up" },
            { ...base, ...metrics, state: "running", health: "healthy", status: "Up" },
            { ...base, ...metrics, state: "exited", health: null, status: "Exited (0) 1 hour ago" },
            { ...base, ...metrics, state: "exited", health: null, status: "Exited (1) 1 hour ago" },
        ]);
        expect(summary.map((s) => [s.key, s.count])).toEqual([
            ["failed", 1],
            ["healthy", 2],
            ["exited", 1],
        ]);
    });
});

describe("workerReport", () => {
    it("treats a worker with no --queue as a default consumer", () => {
        expect(queuesOf({ queues: null })).toEqual(["default"]);
        expect(queuesOf({ queues: "messages, default" })).toEqual(["default", "messages"]);
    });

    it("keeps workers replaced by a deploy out of the alarm and counts consumers from live workers only", () => {
        const report = workerReport(
            [
                { worker: "new-main", last_seen_at: ago(20), queues: MAIN },
                { worker: "new-recs", last_seen_at: ago(40), queues: "recs" },
                { worker: "old-main-1", last_seen_at: ago(58 * 60), queues: MAIN },
                { worker: "old-main-2", last_seen_at: ago(5 * 3600), queues: MAIN },
                { worker: "old-recs", last_seen_at: ago(2 * 3600), queues: "recs" },
            ],
            NOW,
        );
        expect(report.roles.map((r) => [r.key, r.level, r.live.length])).toEqual([
            ["default,exports,imports,messages", "ok", 1],
            ["recs", "ok", 1],
        ]);
        expect(report.stopped.map((w) => w.worker)).toEqual(["old-main-1", "old-recs", "old-main-2"]);
        expect(report.consumers.get("imports")).toBe(1);
        expect(report.consumers.get("recs")).toBe(1);
        expect(report.liveCount).toBe(2);
    });

    it("flags a role with no live worker: its queues have no consumer", () => {
        const report = workerReport(
            [
                { worker: "main", last_seen_at: ago(30), queues: MAIN },
                { worker: "recs", last_seen_at: ago(12 * 60), queues: "recs" },
            ],
            NOW,
        );
        const recs = report.roles.find((r) => r.key === "recs");
        expect(recs).toMatchObject({ level: "critical", problem: "noLiveWorker" });
        expect(report.roles[0]?.key).toBe("recs");
        expect(report.consumers.get("recs")).toBe(0);
    });

    it("warns when more workers went silent recently than are live now", () => {
        const report = workerReport(
            [
                { worker: "a", last_seen_at: ago(30), queues: MAIN },
                { worker: "b", last_seen_at: ago(5 * 60), queues: MAIN },
                { worker: "c", last_seen_at: ago(6 * 60), queues: MAIN },
            ],
            NOW,
        );
        expect(report.roles[0]).toMatchObject({ level: "warning", problem: "lostWorkers" });
    });

    it("retires a silent role whose queues another live role consumes", () => {
        const report = workerReport(
            [
                { worker: "main", last_seen_at: ago(30), queues: MAIN },
                { worker: "legacy", last_seen_at: ago(3 * 3600), queues: "default" },
            ],
            NOW,
        );
        expect(report.roles.map((r) => r.key)).toEqual(["default,exports,imports,messages"]);
        expect(report.stopped.map((w) => w.worker)).toEqual(["legacy"]);
    });
});
