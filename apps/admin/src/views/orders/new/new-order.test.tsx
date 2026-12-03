import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fa from "../../../../messages/fa.json";

const create = vi.hoisted(() => vi.fn());
const idle = () => ({ mutateAsync: vi.fn(), isPending: false });

vi.mock("#/components/ui/toast", () => ({ toast: { add: vi.fn() } }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("#/lib/queries/payments", () => ({
    usePaymentGateways: () => ({
        data: [{ id: 2, code: "cod", title: { fa: "پرداخت در محل", en: "COD" }, enabled: true }],
        isPending: false,
        refetch: vi.fn(),
        isRefetching: false,
    }),
}));
vi.mock("#/lib/queries/shipping", () => ({ useShippingMethods: () => ({ data: [] }) }));
vi.mock("#/lib/products/queries", () => ({ useProductVariations: () => ({ data: [] }), useAttributeTermsMap: () => ({}) }));
vi.mock("#/lib/queries/orders", () => ({
    useCreateOrder: () => ({ mutateAsync: create, isPending: false }),
    useAddOrderShippingLine: idle,
    useApplyOrderCoupon: idle,
    useRecalculateOrderTotals: idle,
    useUpdateOrderStatus: idle,
    useAddOrderNote: idle,
}));

const { NewOrder } = await import("./new-order");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    /** jsdom has no `matchMedia`; the product picker asks it whether to open a popover (desktop) or a sheet. */
    window.matchMedia = ((query: string) => ({
        matches: query.includes("min-width"),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    create.mockReset();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("new order page", () => {
    it("keeps «ثبت سفارش» disabled with the reason until the order can be placed", () => {
        act(() =>
            root.render(
                <QueryClientProvider client={new QueryClient()}>
                    <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                        <NewOrder />
                    </NextIntlClientProvider>
                </QueryClientProvider>,
            ),
        );
        const place = container.querySelector<HTMLButtonElement>('[data-testid="new-order-place"]');
        expect(place?.disabled).toBe(true);
        expect(container.querySelector('[data-testid="new-order-place-reason"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="new-order-blocker"]')?.textContent).toBe(fa.Orders.new.blocked.noItems);
        act(() => place?.click());
        expect(create).not.toHaveBeenCalled();
    });

    it("labels every field (no placeholder stands in for a label)", () => {
        act(() =>
            root.render(
                <QueryClientProvider client={new QueryClient()}>
                    <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                        <NewOrder />
                    </NextIntlClientProvider>
                </QueryClientProvider>,
            ),
        );
        const unlabeled = [
            ...container.querySelectorAll<HTMLElement>("input:not([type=hidden]):not([aria-hidden=true]), textarea"),
        ].filter(
            (el) =>
                !(el.id && container.querySelector(`label[for="${CSS.escape(el.id)}"]`)) &&
                !el.getAttribute("aria-label") &&
                !el.getAttribute("aria-labelledby"),
        );
        expect(unlabeled.map((el) => el.outerHTML.slice(0, 80))).toEqual([]);
    });
});
