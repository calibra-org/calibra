import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProxyError } from "#/lib/queries/api-client";
import type { PageReference } from "#/lib/queries/pages";
import { reasonOf } from "#/test/button-reason";
import { TestShop } from "#/test/shop-fixture";

import en from "../../../../messages/en.json";

import { DeletePageDialog, TrashPageDialog } from "./page-dialogs";

vi.mock("#/lib/i18n/navigation", () => ({
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
    Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * Trash and delete warn about the places that link to a page: trash lists them and still allows
 * it (links hide, saves keep working); delete permanently is blocked while any remain, including
 * references a refused call (409 `E_PAGE_REFERENCED`) brings back.
 */
const FOOTER: PageReference = {
    surface: "design_published",
    page_id: null,
    post_id: null,
    page_key: "footer",
    section_id: "footer-links",
    label: { fa: "طراحی فروشگاه", en: "Shop design" },
};

let container: HTMLDivElement;
let root: Root;
let references: PageReference[];

beforeEach(() => {
    references = [];
    vi.stubGlobal(
        "fetch",
        vi.fn(
            async () =>
                new Response(JSON.stringify({ data: references }), {
                    status: 200,
                    headers: { "content-type": "application/json" },
                }),
        ),
    );
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

async function render(node: ReactNode) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tehran">
                <QueryClientProvider client={client}>
                    <TestShop>{node}</TestShop>
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
    /**
     * The dialog mounts in a portal after its open transition starts, which can take longer than a
     * fixed tick on a cold run; wait for it to exist rather than for an arbitrary delay.
     */
    await vi.waitFor(
        () => {
            if (document.body.querySelector("[role=dialog], [role=alertdialog]") === null) throw new Error("dialog not mounted");
        },
        { timeout: 3000, interval: 10 },
    );
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
    });
}

function confirmButton(): HTMLButtonElement {
    return document.body.querySelector<HTMLButtonElement>("[data-testid=page-dialog-confirm]")!;
}

const PAGE = { id: 5, title: { fa: "درباره ما", en: "About us" } };

describe("TrashPageDialog", () => {
    it("lists the places that link to the page and still allows the trash", async () => {
        references = [FOOTER];
        const onTrash = vi.fn(async () => undefined);
        await render(<TrashPageDialog page={PAGE} open onOpenChange={() => {}} onTrash={onTrash} />);
        expect(document.body.textContent).toContain("Move “درباره ما” to the trash?");
        expect(document.body.textContent).toContain(en.Pages.references.footer);
        expect(reasonOf(confirmButton())).toBeNull();
        await act(async () => confirmButton().click());
        expect(onTrash).toHaveBeenCalledOnce();
    });
});

describe("DeletePageDialog", () => {
    it("blocks the delete while the page is still linked", async () => {
        references = [FOOTER];
        await render(<DeletePageDialog page={PAGE} open onOpenChange={() => {}} onDelete={vi.fn()} />);
        expect(document.body.textContent).toContain("Remove that link in the Composer first.");
        expect(reasonOf(confirmButton())).not.toBeNull();
    });

    it("shows the references a refused delete returns and blocks a retry", async () => {
        const refused = new ProxyError("409", 409, {
            errors: [{ code: "E_PAGE_REFERENCED", message: "Linked", references: [FOOTER] }],
        });
        const onDelete = vi.fn(async () => {
            throw refused;
        });
        await render(<DeletePageDialog page={PAGE} open onOpenChange={() => {}} onDelete={onDelete} />);
        expect(reasonOf(confirmButton())).toBeNull();
        await act(async () => confirmButton().click());
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(onDelete).toHaveBeenCalledOnce();
        expect(document.body.textContent).toContain(en.Pages.references.footer);
        expect(reasonOf(confirmButton())).not.toBeNull();
    });
});
