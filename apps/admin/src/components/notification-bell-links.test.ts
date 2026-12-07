import { describe, expect, it, vi } from "vitest";

import type { AdminNotification } from "#/lib/queries/notifications";

import { entityHref } from "./NotificationBell";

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
