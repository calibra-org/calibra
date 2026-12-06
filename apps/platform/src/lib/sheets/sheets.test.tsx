/**
 * The console's sheets on the shared system: each registered sheet round-trips its params through the
 * `?sheets=` codec, opens from its URL, and renders the not-found state for a bad handle.
 */
import { parseSheetStack, serializeSheetStack } from "@raayti/shared/routes";
import { NextIntlClientProvider } from "next-intl";
import { NuqsAdapter } from "nuqs/adapters/react";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { accountSheet } from "#/components/accounts/account-sheet-definition";
import { invoiceSheet, paymentSheet } from "#/components/billing/billing-sheets-definition";
import { subscriptionSheet } from "#/components/billing/subscription-sheet-definition";
import { planEditorSheet } from "#/components/plans/plan-editor-sheet-definition";
import { editShopSheet } from "#/components/shop/edit-shop-sheet-definition";
import { SHEET_IDS, useSheetEntity } from "#/lib/sheets";

import messages from "../../../messages/en.json";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};
Element.prototype.getAnimations ??= () => [];

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

function Stub(): ReactNode {
    return <p data-testid="sheet-content">{useSheetEntity()}</p>;
}
vi.mock("#/components/plans/PlanEditorSheet", () => ({ PlanEditorSheet: Stub }));
vi.mock("#/components/shop/EditShopSheet", () => ({ EditShopSheet: Stub }));
vi.mock("#/components/billing/BillingDialogs", () => ({ RecordPaymentSheet: Stub, NewInvoiceSheet: Stub }));
vi.mock("#/components/billing/SubscriptionCard", () => ({ EditSubscriptionSheet: Stub }));
vi.mock("#/components/accounts/AccountSheet", () => ({ AccountSheet: Stub }));

const SHEETS = {
    "plans.editor": planEditorSheet,
    "shops.edit": editShopSheet,
    "billing.payment": paymentSheet,
    "billing.invoice": invoiceSheet,
    "billing.subscription": subscriptionSheet,
    "accounts.detail": accountSheet,
} as const;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
    if (root !== null) act(() => root?.unmount());
    container?.remove();
    document.body.innerHTML = "";
});

async function renderHost(id: keyof typeof SHEETS, entity: string) {
    window.history.replaceState(null, "", `/?sheets=${id}~${entity}`);
    const Host = SHEETS[id].Host as () => ReactNode;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
        root?.render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="Asia/Tehran">
                <NuqsAdapter>
                    <Host />
                </NuqsAdapter>
            </NextIntlClientProvider>,
        );
    });
    for (let round = 0; round < 30; round += 1) {
        if (document.querySelector('[data-testid="sheet-content"], [data-testid="sheet-not-found"]') !== null) break;
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 15));
        });
    }
}

describe("console sheets", () => {
    it("registers every declared id", () => {
        expect(Object.keys(SHEETS).sort()).toEqual([...SHEET_IDS].sort());
    });

    it.each(Object.entries(SHEETS))("%s round-trips its params and opens from its URL", async (id, sheet) => {
        const params = sheet.params as unknown as { example: never; parse: (entity: string) => unknown };
        const entry = sheet.entry(params.example);
        const [parsed] = parseSheetStack(serializeSheetStack([entry]));
        expect(parsed).toEqual(entry);
        expect(params.parse(entry.entity)).toEqual(params.example);
        await renderHost(id as keyof typeof SHEETS, entry.entity);
        expect(document.querySelector('[data-testid="sheet-content"]')?.textContent).toBe(entry.entity);
    });

    it.each(Object.keys(SHEETS))("%s renders the not-found state for a bad handle", async (id) => {
        await renderHost(id as keyof typeof SHEETS, "bad!handle");
        expect(document.querySelector('[data-testid="sheet-not-found"]')).not.toBeNull();
    });
});
