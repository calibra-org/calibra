import { describe, expect, it } from "vitest";

import {
    activeMentions,
    buildTimeline,
    foldedMatch,
    insertMention,
    mentionQuery,
    slaCountdown,
    snoozeUntil,
    splitList,
    splitMinutes,
    supportStatusTone,
    ticketKeyAction,
} from "#/lib/support";
import type { SupportEvent, SupportMessage } from "#/lib/types";

const NOW = new Date("2026-12-21T10:00:00.000Z");

function message(id: number, at: string, visibility: "public" | "internal" = "public"): SupportMessage {
    return {
        id,
        ticket_id: 1,
        merged_from_number: null,
        author_kind: "operator",
        visibility,
        member: null,
        agent: { id: 1, name: "Maryam", avatar_url: null },
        body: "x",
        source: "console",
        mentions: [],
        via_macro_id: null,
        attachments: [],
        created_at: at,
    };
}

function event(id: number, kind: string, at: string): SupportEvent {
    return {
        id,
        kind,
        from: null,
        to: null,
        actor_kind: "operator",
        actor_name: null,
        payload: {},
        internal: false,
        created_at: at,
    };
}

describe("supportStatusTone", () => {
    it.each([
        ["new", "info"],
        ["open", "info"],
        ["awaiting_customer", "warning"],
        ["solved", "success"],
        ["on_hold", "neutral"],
        ["closed", "neutral"],
    ])("%s reads %s", (status, tone) => {
        expect(supportStatusTone(status)).toBe(tone);
    });
});

describe("slaCountdown", () => {
    it("has no reading without a target", () => {
        expect(slaCountdown({ state: "none", target: null, due_at: null, ever_breached: false }, NOW)).toEqual({
            state: "none",
            tone: "neutral",
            minutes: null,
            overdue: false,
        });
    });

    it("pauses while waiting on the shop even with a due time", () => {
        const out = slaCountdown(
            { state: "paused", target: "resolution", due_at: "2026-12-21T09:00:00.000Z", ever_breached: false },
            NOW,
        );
        expect(out.overdue).toBe(false);
        expect(out.minutes).toBeNull();
    });

    it("counts minutes left and warns when due soon", () => {
        const out = slaCountdown(
            { state: "due_soon", target: "first_response", due_at: "2026-12-21T10:45:00.000Z", ever_breached: false },
            NOW,
        );
        expect(out).toMatchObject({ minutes: 45, overdue: false, tone: "warning" });
    });

    it("is overdue past the due time even before the sweep stamps the breach", () => {
        const out = slaCountdown(
            { state: "ok", target: "first_response", due_at: "2026-12-21T09:30:00.000Z", ever_breached: false },
            NOW,
        );
        expect(out).toMatchObject({ minutes: -30, overdue: true, tone: "danger" });
    });

    it("is overdue when breached even if the due time is ahead", () => {
        const out = slaCountdown(
            { state: "breached", target: "next_response", due_at: "2026-12-21T10:05:00.000Z", ever_breached: true },
            NOW,
        );
        expect(out.overdue).toBe(true);
    });
});

describe("splitMinutes", () => {
    it("splits the absolute value into days, hours and minutes", () => {
        expect(splitMinutes(-1565)).toEqual({ days: 1, hours: 2, minutes: 5 });
        expect(splitMinutes(59)).toEqual({ days: 0, hours: 0, minutes: 59 });
    });
});

describe("buildTimeline", () => {
    it("interleaves oldest first, drops the created event and puts a message before a same-time event", () => {
        const items = buildTimeline(
            [message(2, "2026-12-21T09:00:00.000Z"), message(1, "2026-12-21T08:00:00.000Z", "internal")],
            [event(5, "status", "2026-12-21T09:00:00.000Z"), event(4, "created", "2026-12-21T07:00:00.000Z")],
        );
        expect(items.map((item) => item.id)).toEqual(["m1", "m2", "e5"]);
    });
});

describe("mentions", () => {
    it("finds the token being typed after whitespace", () => {
        expect(mentionQuery("سلام @مر", 8)).toEqual({ start: 5, query: "مر" });
        expect(mentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    });

    it("ignores an @ inside a word (an email)", () => {
        expect(mentionQuery("a@b", 3)).toBeNull();
    });

    it("inserts a one-token handle and moves the caret past it", () => {
        expect(insertMention("hi @ma rest", 3, 6, "Maryam Ahmadi")).toEqual({ text: "hi @Maryam_Ahmadi  rest", caret: 18 });
    });

    it("keeps only picked operators still mentioned in the body", () => {
        const picked = [
            { id: 1, name: "Maryam Ahmadi" },
            { id: 2, name: "Ali" },
        ];
        expect(activeMentions("لطفاً @Maryam_Ahmadi، ببین", picked)).toEqual([1]);
        expect(activeMentions("@Alix", picked)).toEqual([]);
    });
});

describe("foldedMatch", () => {
    it("matches Arabic letter variants and Persian digits", () => {
        expect(foldedMatch("كيف", "کیف پول")).toBe(true);
        expect(foldedMatch("۱۲", "Order 12")).toBe(true);
        expect(foldedMatch("", null)).toBe(true);
        expect(foldedMatch("x", null, "y")).toBe(false);
    });
});

describe("snoozeUntil", () => {
    it("adds an hour", () => {
        expect(snoozeUntil("1h", NOW)).toBe("2026-12-21T11:00:00.000Z");
    });

    it("wakes tomorrow at 09:00 Tehran", () => {
        expect(snoozeUntil("tomorrow", NOW)).toBe("2026-12-22T05:30:00.000Z");
    });

    it("wakes on the next Saturday at 09:00 Tehran", () => {
        /** 2026-12-21 is a Monday; the next Saturday is the 26th. */
        expect(snoozeUntil("saturday", NOW)).toBe("2026-12-26T05:30:00.000Z");
        /** On a Saturday it is the following week's. */
        expect(snoozeUntil("saturday", new Date("2026-12-26T10:00:00.000Z"))).toBe("2027-01-02T05:30:00.000Z");
    });
});

describe("splitList / ticketKeyAction", () => {
    it("splits on commas, Persian commas and lines", () => {
        expect(splitList("a، b,a\n c ,")).toEqual(["a", "b", "c"]);
    });

    it("maps physical keys so the Persian layout works", () => {
        expect(ticketKeyAction("KeyE")).toBe("solve");
        expect(ticketKeyAction("KeyZ")).toBeNull();
    });
});
