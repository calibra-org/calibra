import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ComposerStatus } from "#/lib/queries/composer";
import { reasonOf } from "#/test/button-reason";
import { TestShop } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

const state = vi.hoisted(() => ({ status: undefined as unknown }));

vi.mock("next/image", () => ({
    default: ({ src, alt }: { src: string; alt: string }) => <span data-src={src} aria-label={alt} />,
}));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));
vi.mock("#/lib/shop/shop-info-context", () => ({
    useShopInfo: () => ({ name: "ولتا", slug: "electro", storefrontUrl: "https://volta.ir" }),
}));
vi.mock("#/lib/queries/composer", () => ({
    useComposerStatus: () => ({ data: state.status, isError: false, isPending: false }),
}));
vi.mock("#/lib/queries/pages", () => ({
    usePageCounts: () => ({ data: { all: 4, published: 3, hidden: 0, draft: 1, trash: 0 } }),
}));
vi.mock("#/lib/queries/storefront-templates", () => ({
    useStorefrontTemplates: () => ({
        isPending: false,
        data: {
            current: "bazaar",
            preview_allowed: false,
            templates: [
                {
                    key: "bazaar",
                    name: "بازار",
                    is_current: true,
                    composable: true,
                    preview_image: "/template-previews/bazaar.webp",
                },
            ],
        },
    }),
}));

const { DesignView } = await import("./design-view");
const { DesignPrimaryAction, DesignViewShopAction } = await import("./design-actions");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mina = { id: 7, name: "مینا" };
const LIVE: ComposerStatus = {
    template: "bazaar",
    composable: true,
    published: { id: 30, number: 3, published_at: "2026-12-02T08:00:00Z", published_by: mina },
    has_unpublished_changes: true,
    draft_updated_at: "2026-12-03T09:00:00Z",
    draft_updated_by: mina,
    editing: { by: mina, since: "2026-12-03T09:30:00Z" },
    version_count: 8,
    recent_versions: [
        {
            id: 30,
            number: 3,
            source: "restore",
            note: "بنر زمستانه",
            published_at: "2026-12-02T08:00:00Z",
            published_by: mina,
            is_current: true,
        },
        {
            id: 29,
            number: 2,
            source: "publish",
            note: null,
            published_at: "2026-12-01T08:00:00Z",
            published_by: null,
            is_current: false,
        },
    ],
    look: { name: "ولتا", tagline: "تکنولوژی هر روز", brand_color: "#0f766e", logo_url: null },
    page_sections: { home: 17, product: 6, listing: 7 },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function render(node: ReactNode) {
    act(() => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <TestShop>{node}</TestShop>
            </NextIntlClientProvider>,
        );
    });
}

const q = (id: string) => container.querySelector(`[data-testid=${id}]`);

describe("Shop design", () => {
    it("shows what is live, the waiting draft, who is editing and the latest versions", () => {
        state.status = LIVE;
        render(<DesignView />);
        const statusCard = q("design-status-card")!.textContent!;
        expect(statusCard).toContain("نسخهٔ ۳");
        expect(statusCard).toContain("تغییرات منتشرنشده");
        expect(q("design-editing-now")!.textContent).toContain("مینا");
        const versions = q("design-versions-card")!;
        expect(versions.querySelectorAll("li")).toHaveLength(2);
        expect(versions.textContent).toContain("فعلی");
        expect(versions.textContent).toContain("بازگردانی");
        expect(versions.textContent).toContain("«بنر زمستانه»");
        expect(versions.textContent).toContain("۶ نسخهٔ قدیمی‌تر");
    });

    it("opens the editor on each fixed page from its tile, and lists content pages", () => {
        state.status = LIVE;
        render(<DesignView />);
        for (const page of ["home", "product", "listing"]) {
            const tile = q(`design-tile-${page}`) as HTMLButtonElement;
            expect(tile.type).toBe("submit");
            const form = tile.closest("form")!;
            expect(form.getAttribute("action")).toBe("/api/composer/aurora/launch");
            expect(form.getAttribute("target")).toBe("_blank");
            expect(form.querySelector<HTMLInputElement>("input[name=page]")!.value).toBe(page);
        }
        expect(q("design-tile-home")!.textContent).toContain("۱۷ بخش");
        const content = q("design-tile-content") as HTMLAnchorElement;
        expect(content.getAttribute("href")).toBe("/pages");
        expect(content.textContent).toContain("۴ صفحه");
        expect(q("design-change-template")!.getAttribute("href")).toBe("/templates");
        expect(q("design-preview")!.textContent).toContain("volta.ir");
    });

    it("explains a fixed-layout template and links the picker instead of offering the editor", () => {
        state.status = {
            ...LIVE,
            composable: false,
            published: null,
            editing: null,
            recent_versions: [],
            version_count: 0,
            look: null,
            page_sections: null,
        } satisfies ComposerStatus;
        render(
            <>
                <DesignPrimaryAction />
                <DesignView />
            </>,
        );
        expect(q("design-status-card")).toBeNull();
        expect(q("design-pages")).toBeNull();
        expect(q("design-not-composable")!.querySelector("a")!.getAttribute("href")).toBe("/templates");
        expect(reasonOf(q("design-open-editor"))).toBe(fa.Composer.customizeUnavailable);
    });

    it("has one primary, and View shop opens the live shop in a new tab", () => {
        state.status = LIVE;
        render(
            <>
                <DesignViewShopAction />
                <DesignPrimaryAction />
                <DesignView />
            </>,
        );
        expect(container.querySelectorAll('[data-variant="primary"]')).toHaveLength(1);
        const view = q("design-view-shop") as HTMLAnchorElement;
        expect(view.getAttribute("href")).toBe("https://volta.ir/");
        expect(view.getAttribute("target")).toBe("_blank");
    });
});
