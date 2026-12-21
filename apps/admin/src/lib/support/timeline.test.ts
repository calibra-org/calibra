import { describe, expect, it } from "vitest";

import { buildTimeline, GROUP_WINDOW_MS, type TimelineEntry } from "./timeline";

const day = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

const shop = (id: number, at: number, mine = true): TimelineEntry<string, string> => ({
    kind: "message",
    id,
    at,
    author: { kind: "member", key: "7" },
    mine,
    value: `m${id}`,
});
const sara = (id: number, at: number): TimelineEntry<string, string> => ({
    kind: "message",
    id,
    at,
    author: { kind: "operator", key: "سارا رحیمی" },
    mine: false,
    value: `m${id}`,
});
const event = (id: number, at: number): TimelineEntry<string, string> => ({ kind: "event", id, at, value: `e${id}` });

const shape = (items: ReturnType<typeof buildTimeline<string, string>>) =>
    items.map((item) => (item.kind === "group" ? `group:${item.messages.map((m) => m.id).join(",")}` : item.kind));

describe("buildTimeline", () => {
    it("folds one author's messages within the window under one header", () => {
        const items = buildTimeline([shop(1, day(1, 9)), shop(2, day(1, 9, 5)), sara(3, day(1, 9, 6))], undefined);
        expect(shape(items)).toEqual(["day", "group:1,2", "group:3"]);
    });

    it("starts a new group after the window, a day change or an event", () => {
        const items = buildTimeline(
            [
                shop(1, day(1, 9)),
                shop(2, day(1, 9) + GROUP_WINDOW_MS + 1),
                event(10, day(1, 10)),
                shop(3, day(1, 10, 1)),
                shop(4, day(2, 8)),
            ],
            undefined,
        );
        expect(shape(items)).toEqual(["day", "group:1", "group:2", "event", "group:3", "day", "group:4"]);
    });

    it("puts the unread divider before the first newer message someone else wrote", () => {
        const items = buildTimeline([shop(1, day(1, 9)), sara(2, day(1, 10)), shop(3, day(1, 11)), sara(4, day(1, 12))], 1);
        expect(shape(items)).toEqual(["day", "group:1", "unread", "group:2", "group:3", "group:4"]);
    });

    it("skips the divider for the reader's own newer messages and when nothing was read", () => {
        expect(shape(buildTimeline([shop(1, day(1, 9)), shop(2, day(1, 10))], 1))).not.toContain("unread");
        expect(shape(buildTimeline([sara(1, day(1, 9))], null))).not.toContain("unread");
        expect(shape(buildTimeline([sara(1, day(1, 9)), sara(2, day(1, 9, 1))], 2))).not.toContain("unread");
    });

    it("orders by time, then id", () => {
        const items = buildTimeline([sara(5, day(1, 9)), shop(4, day(1, 9))], undefined);
        expect(shape(items)).toEqual(["day", "group:4", "group:5"]);
    });
});
