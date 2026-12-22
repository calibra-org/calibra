import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AiBudgetLimits, AiPolicyDetail } from "#/lib/queries/ai";
import { reasonOf } from "#/test/button-reason";
import { TestShop, testCapabilities, testShopValue } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

const state = vi.hoisted(() => ({ mutateAsync: vi.fn(), toast: vi.fn() }));

const LIMITS: AiBudgetLimits = {
    price_drift_max_pct: 30,
    products_touched_per_day: 100,
    bulk_items_max: 500,
    bulk_items_per_day: 2000,
    coupon_max_percent: 50,
    coupon_max_fixed_rial: 20_000_000,
    trash_per_day: 50,
    customer_rows_per_day: 500,
    customer_export_max_rows: 5000,
    writes_per_day: 2000,
};
const TABLE = { owner: LIMITS, admin: LIMITS, staff: { ...LIMITS, price_drift_max_pct: 15 } };
const POLICY: AiPolicyDetail = {
    enabled: true,
    staff_mode: "read",
    self_approve: false,
    unverified_clients: "owners_admins",
    media_import_hosts: ["cdn.example.com"],
    budgets: TABLE,
    defaults: TABLE,
    updated_at: null,
    updated_by: null,
};

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
    usePathname: () => "/ai/policy",
}));
vi.mock("#/components/ui/toast", () => ({ toast: { add: state.toast } }));
vi.mock("#/lib/queries/ai", async (original) => ({
    ...(await original<typeof import("#/lib/queries/ai")>()),
    useAiPolicy: () => ({ data: POLICY, isPending: false, isError: false }),
    useUpdateAiPolicy: () => ({ mutateAsync: state.mutateAsync, isError: false }),
}));

const { AiPolicyView } = await import("./ai-policy-view");
const { AiSectionChrome } = await import("#/views/ai/ai-section-chrome");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    state.mutateAsync = vi.fn().mockResolvedValue({ data: POLICY });
    state.toast.mockClear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
});

function render(value = testShopValue()) {
    act(() => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <TestShop value={value}>
                    <AiSectionChrome>
                        <AiPolicyView />
                    </AiSectionChrome>
                </TestShop>
            </NextIntlClientProvider>,
        );
    });
}

const enabledSwitch = () => container.querySelector<HTMLElement>("#ai-policy-enabled")!;
const click = (element: HTMLElement) => act(() => element.click());

const save = () => container.querySelector<HTMLButtonElement>("[data-testid=ai-policy-save]")!;
const hosts = () => container.querySelector<HTMLTextAreaElement>("#ai-policy-hosts")!;

function type(element: HTMLTextAreaElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    act(() => {
        setter.call(element, value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

describe("AI policy page", () => {
    it("sits under the section header, with the policy tab's subtitle and its save button in the header", () => {
        render();
        const header = container.querySelector("[data-slot=page-header-actions]")!.closest("div:has(h1)")!;
        expect(container.querySelector("h1")?.textContent).toBe(fa.ai.common.section.title);
        expect(container.textContent).toContain(fa.ai.common.section.subtitles.policy);
        expect(header.contains(save())).toBe(true);
    });

    it("saves the host list with the header button only once it changed, and refuses an IP", async () => {
        render();
        expect(reasonOf(save())).toBe(fa.Common.reasons.nothingChanged);
        expect(hosts().value).toBe("cdn.example.com");

        type(hosts(), "cdn.example.com\n10.0.0.1");
        expect(container.textContent).toContain("«10.0.0.1» نشانی IP است");
        expect(reasonOf(save())).toBe(fa.Common.reasons.fixErrors);

        type(hosts(), "cdn.example.com\nIMG.example.org");
        expect(reasonOf(save())).toBeNull();
        await act(async () => save().click());
        expect(state.mutateAsync).toHaveBeenCalledWith({ media_import_hosts: ["cdn.example.com", "img.example.org"] });
    });

    it("lets everyone else read the policy with every control disabled", () => {
        render(testShopValue({ role: "admin", capabilities: testCapabilities(["ai.policy"]) }));
        expect(container.querySelector("[data-testid=ai-policy-save]")).toBeNull();
        expect(container.textContent).toContain("فقط مالک فروشگاه این تنظیمات را تغییر می‌دهد");
        expect(hosts().disabled).toBe(true);
        expect(container.querySelector<HTMLInputElement>("input#ai-policy-enabled")?.disabled).toBe(true);
    });

    it("lists every budget for every role", () => {
        render();
        expect(container.querySelectorAll("[id^=ai-budget-owner-]")).toHaveLength(10);
        expect(container.querySelectorAll("[id^=ai-budget-staff-]")).toHaveLength(10);
        expect(container.textContent).toContain("ردیف‌های هر خروجی مشتری");
    });

    it("collapses a switch flipped off and back on inside the quiet window into no write", () => {
        vi.useFakeTimers();
        render();
        click(enabledSwitch());
        click(enabledSwitch());
        act(() => vi.advanceTimersByTime(2000));
        expect(state.mutateAsync).not.toHaveBeenCalled();
    });

    it("writes a settled switch once", async () => {
        vi.useFakeTimers();
        render();
        click(enabledSwitch());
        await act(async () => vi.advanceTimersByTime(2000));
        expect(state.mutateAsync).toHaveBeenCalledTimes(1);
        expect(state.mutateAsync).toHaveBeenCalledWith({ enabled: false });
    });

    it("still sends a switch flipped right before the page goes away", () => {
        vi.useFakeTimers();
        render();
        click(enabledSwitch());
        act(() => root.unmount());
        expect(state.mutateAsync).toHaveBeenCalledWith({ enabled: false });
        root = createRoot(container);
    });

    it("says why a settled write was refused", async () => {
        vi.useFakeTimers();
        state.mutateAsync = vi.fn().mockRejectedValue(new Error("boom"));
        render();
        click(enabledSwitch());
        await act(async () => vi.advanceTimersByTime(2000));
        expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ data: { tone: "error" } }));
    });
});
