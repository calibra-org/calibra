import { describe, expect, it, vi } from "vitest";

import type { AdminNotification } from "#/lib/queries/notifications";

import { entityHref } from "./notification-panel";

vi.mock("#/views/orders/list/order-preview-sheet-definition", () => ({ orderPreviewSheet: { useSheet: () => ({}) } }));
vi.mock("#/lib/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: vi.fn() }) }));

function notification(overrides: Partial<AdminNotification>): AdminNotification {
    return {
        id: 1,
        type: "order.placed",
        title_key: "x",
        body_key: null,
        params: {},
        title: "x",
        body: null,
        entity_kind: null,
        entity_id: null,
        attention: true,
        read_at: null,
        created_at: null,
        ...overrides,
    };
}

/** Where the bell's AI notifications open (`docs/mcp.md` §3.4). */
describe("AI notification links", () => {
    it("opens a plan's approval by its mpl_ handle, else the approvals list", () => {
        expect(
            entityHref(
                notification({
                    type: "ai.approval_requested",
                    entity_kind: "ai_plan",
                    entity_id: 7,
                    params: { plan: "mpl_AbC_12-x" },
                }),
            ),
        ).toBe("/ai/approvals/mpl_AbC_12-x");
        expect(entityHref(notification({ type: "ai.approval_decided", entity_kind: "ai_plan", entity_id: 7 }))).toBe(
            "/ai/approvals",
        );
        expect(
            entityHref(notification({ type: "ai.approval_requested", entity_kind: "ai_plan", params: { plan: "../../orders" } })),
        ).toBe("/ai/approvals");
    });

    it.each(["ai.connected", "ai.connection_revoked"] as const)("opens the AI page for %s", (type) => {
        expect(entityHref(notification({ type, entity_kind: "ai_grant", entity_id: 3 }))).toBe("/ai");
    });

    it("opens the AI policy, where the budgets are set, for a budget hit", () => {
        expect(entityHref(notification({ type: "ai.budget_hit", entity_kind: null, entity_id: null }))).toBe("/ai/policy");
    });

    it("opens the tokens tab for a new personal token", () => {
        expect(entityHref(notification({ type: "ai.personal_token_created", entity_kind: "ai_grant", entity_id: 3 }))).toBe(
            "/ai?tab=tokens",
        );
    });

    it("leaves the other kinds as they were", () => {
        expect(entityHref(notification({ type: "order.placed", entity_kind: "order", entity_id: 12 }))).toBe("/orders/12");
        expect(entityHref(notification({ type: "export.finished", entity_kind: "order_export", entity_id: 4 }))).toBeNull();
    });
});

/** Where the bell's support notifications open (`docs/support.md` §5). */
describe("support notification links", () => {
    it("opens a ticket's thread, or the tickets list without an id", () => {
        expect(entityHref(notification({ type: "support.replied", entity_kind: "support_ticket", entity_id: 42 }))).toBe(
            "/support/42",
        );
        expect(entityHref(notification({ type: "support.solved", entity_kind: "support_ticket", entity_id: null }))).toBe(
            "/support",
        );
    });

    it("opens the tickets list for an incident update", () => {
        expect(entityHref(notification({ type: "support.incident_update", entity_kind: "support_incident", entity_id: 3 }))).toBe(
            "/support",
        );
    });
});

describe("sales invoice notification links", () => {
    it.each(["sales_invoice.paid", "sales_invoice.stock_blocked"] as const)("opens the document for %s", (type) => {
        expect(entityHref(notification({ type, entity_kind: "sales_invoice", entity_id: 9 }))).toBe("/invoices/9");
    });
});
