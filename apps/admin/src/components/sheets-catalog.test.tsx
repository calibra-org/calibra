/**
 * Every registered sheet: its id is declared, its example params round-trip through the `?sheets=`
 * codec, its URL opens it (the content mounts with the params from the URL), and a handle its schema
 * rejects renders the not-found state. The contents are stubbed (each reports the params it read),
 * so this pins the registration and the URL contract; each sheet's own behaviour has its own tests.
 */
import { NextIntlClientProvider } from "next-intl";
import { NuqsAdapter } from "nuqs/adapters/react";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseSheetStack, SHEET_IDS, type SheetId, serializeSheetStack, useSheetEntity, useSheetLayer } from "#/lib/sheets";

import messages from "../../messages/en.json";

import { SHEETS } from "./sheets-catalog";
import { GLOBAL_SHEETS } from "./sheets-global";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};
Element.prototype.getAnimations ??= () => [];
window.matchMedia ??= (query: string) =>
    ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
    }) as MediaQueryList;

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

/** A stand-in content: prints the layer it was mounted in. */
function stub(): () => ReactNode {
    return function StubContent() {
        const layer = useSheetLayer();
        const entity = useSheetEntity();
        return <p data-testid="sheet-content">{`${layer?.sheet}|${entity}`}</p>;
    };
}

vi.mock("#/views/orders/list/quick-preview-drawer", () => ({ QuickPreviewDrawer: stub() }));
vi.mock("#/views/orders/pdf/order-pdf-sheet", () => ({ OrderPdfSheet: stub() }));
vi.mock("#/views/products/_taxonomy-shared/taxonomy-detail-sheet", () => ({ TaxonomyDetailSheet: stub() }));
vi.mock("#/views/customers/list/new-customer-sheet", () => ({ NewCustomerSheet: stub() }));
vi.mock("#/views/marketing/deals/deal-sheet", () => ({ DealSheet: stub() }));
vi.mock("#/views/marketing/deals/bulk-deal-sheet", () => ({ BulkDealSheet: stub() }));
vi.mock("#/views/coupons/dialogs/quick-test-sheet", () => ({ QuickTestSheet: stub() }));
vi.mock("#/views/coupons/dialogs/expiry-sheet", () => ({ ExpirySheet: stub() }));
vi.mock("#/views/sales-invoices/send/send-sheet", () => ({ SendSheet: stub() }));
vi.mock("#/views/sales-invoices/version/version-sheet", () => ({ VersionSheet: stub() }));
vi.mock("#/views/sales-invoices/export/export-sheet", () => ({ ExportSheet: stub() }));
vi.mock("#/views/products/list/quick-edit/quick-edit-sheet", () => ({ QuickEditSheet: stub() }));
vi.mock("#/views/products/detail/cards/choices-sheet", () => ({ ChoicesSheet: stub() }));
vi.mock("#/views/products/detail/cards/version-sheet", () => ({ VersionSheet: stub() }));
vi.mock("#/views/products/reviews/review-detail-sheet", () => ({ ReviewDetailSheet: stub() }));
vi.mock("#/views/store-config/shipping/shipping-method-dialog", () => ({ ShippingMethodDialog: stub() }));
vi.mock("#/views/media/media-details-modal", () => ({ MediaDetailsSheet: stub() }));
vi.mock("#/views/settings/recommendations/explain-sheet", () => ({ RecsExplainSheet: stub() }));
vi.mock("#/views/settings/recommendations/headline-sheet", () => ({ RecsHeadlineSheet: stub() }));
vi.mock("#/views/posts/editor/versions-sheet", () => ({ PostVersionsSheet: stub() }));
vi.mock("#/views/posts/categories/category-sheet", () => ({ PostCategorySheet: stub() }));
vi.mock("#/views/posts/tags/tag-sheet", () => ({ PostTagSheet: stub() }));
vi.mock("#/views/posts/comments/comment-sheet", () => ({ PostCommentSheet: stub() }));

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
    if (root !== null) act(() => root?.unmount());
    container?.remove();
    document.body.innerHTML = "";
    root = null;
    container = null;
});

async function renderHost(id: SheetId, entity: string) {
    window.history.replaceState(null, "", `/?sheets=${id}~${entity}`);
    const { Host } = SHEETS[id];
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
        const ready =
            document.querySelector('[data-testid="sheet-content"]') !== null ||
            document.querySelector('[data-testid="sheet-not-found"]') !== null;
        if (ready) break;
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 15));
        });
    }
}

const entries = Object.entries(SHEETS) as [SheetId, (typeof SHEETS)[SheetId]][];

describe("the sheets catalog", () => {
    it("registers exactly the declared ids, each under its own id", () => {
        expect(Object.keys(SHEETS).sort()).toEqual([...SHEET_IDS].sort());
        for (const [id, sheet] of entries) expect(sheet.id).toBe(id);
    });

    it("SheetsHost mounts exactly the global sheets", () => {
        const global = entries.filter(([, sheet]) => sheet.scope === "global").map(([id]) => id);
        expect(GLOBAL_SHEETS.map((sheet) => sheet.id).sort()).toEqual(global.sort());
    });

    it.each(entries)("%s: its example params round-trip through the codec", (id, sheet) => {
        const entry = sheet.entry(sheet.params.example);
        expect(entry.sheet).toBe(id);
        const raw = serializeSheetStack([entry]);
        expect(raw).not.toMatch(/[\s,]/u);
        const [parsed] = parseSheetStack(raw);
        expect(parsed).toEqual(entry);
        expect(sheet.params.parse(parsed?.entity ?? "")).toEqual(sheet.params.example);
        expect(sheet.href(sheet.params.example)).toBe(`?sheets=${id}~${entry.entity}`);
    });

    it.each(entries)("%s: its URL opens it with the params from the URL", async (id, sheet) => {
        const entity = sheet.entry(sheet.params.example).entity;
        await renderHost(id, entity);
        expect(document.querySelector('[data-testid="sheet-content"]')?.textContent).toBe(`${id}|${entity}`);
        expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    });

    it.each(entries)("%s: a bad handle renders the not-found state", async (id) => {
        await renderHost(id, "bad!handle");
        expect(document.querySelector('[data-testid="sheet-not-found"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="sheet-content"]')).toBeNull();
    });
});
