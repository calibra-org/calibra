import { describe, expect, it } from "vitest";

import { type CustomerActivityCopy, customerActivity, noteIdOf } from "./customer-activity";
import { diffTags } from "./tags-card";

const COPY: CustomerActivityCopy = {
    order: ({ number, total }) => `order ${number} ${total}`,
    orderStatus: (status) => `status ${status}`,
    note: "note",
    status: (to) => `account ${to}`,
    statusName: (status) => status.toUpperCase(),
    reason: (reason) => `because ${reason}`,
    marketing: ({ channel, on }) => `${channel} ${on ? "on" : "off"}`,
    impersonation: "signed in as",
};

describe("customerActivity", () => {
    const rows = customerActivity(
        [
            {
                kind: "order",
                occurredAt: "2026-11-20T10:00:00Z",
                payload: { order_id: "55", number: "1240", grand_total_minor: 10_000, status: "processing" },
                actor: null,
            },
            {
                kind: "note",
                occurredAt: "2026-11-21T10:00:00Z",
                payload: { note_id: "9", body: "VIP" },
                actor: { id: "1", email: "owner@shop.test" },
            },
            {
                kind: "status",
                occurredAt: "2026-11-22T10:00:00Z",
                payload: { from: "active", to: "suspended", reason: "fraud" },
                actor: { id: "1", email: "owner@shop.test" },
            },
            { kind: "marketing", occurredAt: "2026-11-23T10:00:00Z", payload: { channel: "sms", opt_in: true }, actor: null },
        ],
        COPY,
        "en",
    );

    it("links an order row to the order and credits the customer", () => {
        expect(rows[0]).toMatchObject({
            id: "order:55",
            href: "/orders/55",
            body: "status processing",
            actor: { kind: "customer" },
        });
        expect(String(rows[0]?.title)).toContain("order 1240");
    });

    it("makes notes deletable by their note id and never shows an email as the actor", () => {
        expect(rows[1]).toMatchObject({ id: "note:9", deletable: true, body: "VIP", actor: { kind: "user" } });
        expect(JSON.stringify(rows)).not.toContain("owner@shop.test");
        expect(noteIdOf(rows[1]!)).toBe(9);
        expect(noteIdOf(rows[0]!)).toBeNull();
    });

    it("reads status and consent changes as sentences", () => {
        expect(rows[2]).toMatchObject({ title: "account SUSPENDED", body: "because fraud", tone: "danger" });
        expect(rows[3]).toMatchObject({ title: "sms on", actor: { kind: "customer" } });
    });
});

describe("diffTags", () => {
    it("reports what was added and removed by name", () => {
        expect(diffTags(["vip", "b2b"], ["vip", "wholesale"])).toEqual({ added: ["wholesale"], removed: ["b2b"] });
        expect(diffTags([], [])).toEqual({ added: [], removed: [] });
    });
});
