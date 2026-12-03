import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminReturnRequest } from "#/lib/queries/returns";

import fa from "../../../messages/fa.json";

const mutate = vi.hoisted(() => vi.fn());
const current = vi.hoisted(() => ({ row: null as AdminReturnRequest | null }));

vi.mock("#/components/ui/toast", () => ({ toast: { add: vi.fn() } }));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));
vi.mock("#/lib/queries/returns", () => ({
    useReturn: () => ({ data: current.row, isPending: false, error: null, refetch: vi.fn(), isRefetching: false }),
    useReturnAction: () => ({ mutate, isPending: false }),
}));

const { ReturnDetail, reviewerName } = await import("./return-detail");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

const ROW: AdminReturnRequest = {
    id: 2,
    return_number: 1001,
    status: "received",
    reason: "damaged",
    item_count: 1,
    refund_amount: null,
    requested_at: "2026-11-28T10:00:00Z",
    order_id: 55,
    order_number: 1240,
    order_total_minor: 4_540_000,
    order_status: "completed",
    description: "Box was crushed",
    photos: [],
    admin_note: null,
    decided_at: "2026-11-28T11:00:00Z",
    received_at: "2026-11-29T11:00:00Z",
    refunded_at: null,
    cancelled_at: null,
    items: [
        {
            id: 1,
            order_line_item_id: 9,
            name: "Nokia 105",
            sku: "DK-1",
            variant_label: "مشکی",
            quantity: 1,
            image_url: null,
            refund_estimate: 3_720_000,
        },
    ],
    refund_id: null,
    customer: { id: 7, name: "Sara Karimi", phone: "+989121234567" },
    decided_by: { id: 1, name: null },
    created_at: null,
    updated_at: null,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    mutate.mockReset();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
});

function render(row: AdminReturnRequest) {
    current.row = row;
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <ReturnDetail id={row.id} />
            </NextIntlClientProvider>,
        ),
    );
}

const primary = () => container.querySelector<HTMLButtonElement>('[data-slot="button"][data-variant="primary"]');

describe("return record page", () => {
    it("offers the refund as the header primary and confirms it before anything is sent", async () => {
        render(ROW);
        expect(primary()?.textContent).toContain("بازپرداخت");
        act(() => primary()?.click());
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 50));
        });
        expect(mutate).not.toHaveBeenCalled();
        const confirm = document.querySelector<HTMLButtonElement>('[data-testid="return-confirm"]');
        expect(confirm).not.toBeNull();
        expect(document.body.textContent).toContain("به موجودی");
        act(() => confirm?.click());
        expect(mutate).toHaveBeenCalledTimes(1);
        expect(mutate.mock.calls[0]?.[0]).toMatchObject({ id: 2, action: "refund", restock: true });
    });

    it("has no primary once the return is final, and shows the variant under the name", () => {
        render({ ...ROW, status: "refunded", refund_amount: 3_720_000, refunded_at: "2026-11-30T10:00:00Z" });
        expect(primary()).toBeNull();
        expect(container.textContent).toContain("مشکی");
        expect(container.querySelector("h1")?.textContent).toContain("#");
    });

    it("never names the reviewer by email", () => {
        expect(reviewerName("owner@shop.test")).toBeNull();
        expect(reviewerName(" مریم ")).toBe("مریم");
        expect(reviewerName(null)).toBeNull();
    });
});
