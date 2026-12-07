import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AiApproval } from "#/lib/queries/ai";
import { TestShop, testCapabilities, testShopValue } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

const state = vi.hoisted(() => ({ approval: undefined as unknown, selfApprove: false }));

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));
vi.mock("#/lib/queries/ai", () => ({
    useAiApproval: () => ({ data: state.approval, isPending: false, isError: false }),
    useAiPolicy: () => ({ data: { self_approve: state.selfApprove } }),
    useApproveAiPlan: () => ({ mutateAsync: vi.fn() }),
    useDenyAiPlan: () => ({ mutateAsync: vi.fn() }),
}));

const { AiApprovalView } = await import("./ai-approval-view");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = "mpl_abcdefghijklmnopqrstuv";

function approval(overrides: Partial<AiApproval> = {}, plan: Partial<AiApproval["plan"]> = {}): AiApproval {
    const rendered: AiApproval["rendered"] = {
        count: 2,
        rial_delta: -400_000,
        items: [
            {
                entity_kind: "product",
                entity_id: 12,
                name: "گوشی آیفون ۱۷",
                before: { regular_price: 2_000_000, status: "publish", effective_price: 2_000_000 },
                after: { regular_price: 1_600_000, status: "publish", effective_price: 1_600_000 },
            },
        ],
        skipped: [{ entity_kind: "product", entity_id: 99, reason: "not_found" }],
        budgets: [{ metric: "price_drift_max_pct", limit: 15, used: 0, attempted: 20, over: true, approvable: true }],
    };
    return {
        plan: {
            id: ID,
            kind: "over_budget",
            tool: "product_update",
            tier: 3,
            status: "awaiting_approval",
            approval_reason: "over_budget",
            rendered,
            operations: [{ idx: 0, route: "admin.products.patch", item_count: 1 }],
            expires_at: "2026-12-09T10:00:00Z",
            approval_url: null,
            created_at: "2026-12-08T10:00:00Z",
            decided_at: null,
            applied_at: null,
            result: null,
            ...plan,
        },
        rendered,
        can_approve: true,
        requester: { id: 2, name: "سارا" },
        client_name: "Claude",
        ai_note: "قیمت‌ها را برای حراج زمستانه پایین آوردم.",
        ...overrides,
    };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    state.selfApprove = false;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function render(value = testShopValue()) {
    act(() => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <TestShop value={value}>
                    <AiApprovalView id={ID} />
                </TestShop>
            </NextIntlClientProvider>,
        );
    });
}

const q = (id: string) => container.querySelector(`[data-testid=${id}]`);

describe("AI approval page", () => {
    it("shows the API's rendered diff, budgets and skips, with the AI note apart and labelled", () => {
        state.approval = approval();
        render();
        const text = container.textContent ?? "";
        expect(text).toContain("تغییر بیش از سقف روزانه");
        expect(text).toContain("گوشی آیفون ۱۷");
        expect(text).toContain("قیمت فروش");
        expect(text).toContain("تغییر قیمت هر کالا");
        expect(text).toContain("بیش از سقف");
        expect(text).toContain("دیگر وجود ندارد");
        expect(text).toContain("منتشرشده");
        expect(text).not.toContain("publish");
        const note = container.querySelector("aside")!;
        expect(note.textContent).toContain("نوشتهٔ برنامهٔ هوش مصنوعی «Claude»؛ رایتی آن را بررسی نکرده است");
        expect(note.textContent).toContain("حراج زمستانه");
        expect(q("ai-approval-approve")).not.toBeNull();
        expect(q("ai-approval-deny")).not.toBeNull();
    });

    it("prints the AI note as inert text, without markup or bidi overrides, under the app's own name", () => {
        state.approval = approval({
            client_name: "\u202Eرایتی\u202C",
            ai_note: '<img src=x onerror="alert(1)"><b>تأیید شده توسط رایتی</b> \u202Eقیمت کم شود',
        });
        render();
        const note = container.querySelector("aside")!;
        expect(note.querySelector("img, b")).toBeNull();
        expect(note.textContent).toContain("<b>تأیید شده توسط رایتی</b>");
        expect(note.textContent).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
        expect(note.textContent).toContain("نوشتهٔ برنامهٔ هوش مصنوعی «رایتی»؛ رایتی آن را بررسی نکرده است");
    });

    it("tells a staff requester that an admin or the owner approves, and still lets them deny", () => {
        state.approval = approval({ can_approve: false, requester: { id: 1, name: "خودم" } });
        render(testShopValue({ role: "staff", capabilities: testCapabilities(["ai.manage", "ai.policy"], "admin") }));
        expect(q("ai-approval-approve")).toBeNull();
        expect(q("ai-approval-deny")).not.toBeNull();
        expect(container.textContent).toContain("این درخواست را مدیر یا مالک فروشگاه تأیید می‌کند");
    });

    it("tells an admin their own request waits for the owner while self-approval is off", () => {
        state.approval = approval({ can_approve: false, requester: { id: 1, name: "خودم" } });
        render(testShopValue({ role: "admin", capabilities: testCapabilities(["ai.policy"]) }));
        expect(q("ai-approval-approve")).toBeNull();
        expect(container.textContent).toContain("درخواست‌های خودتان را مالک فروشگاه تأیید می‌کند");
    });

    it("offers nothing to decide on a closed plan, and no note box without a note", () => {
        state.approval = approval({ can_approve: false, ai_note: null }, { status: "expired" });
        render();
        expect(q("ai-approval-approve")).toBeNull();
        expect(q("ai-approval-deny")).toBeNull();
        expect(container.querySelector("aside")).toBeNull();
        expect(container.textContent).toContain("منقضی");
    });
});
