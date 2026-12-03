import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveGridEmpty } from "#/components/ui/data-grid/data-table-empty";

import en from "../../../messages/en.json";
import fa from "../../../messages/fa.json";

import { EmptyState } from "./empty-state";
import { EMPTY_ILLUSTRATION_NAMES, EMPTY_ILLUSTRATIONS, EmptyIllustration } from "./illustrations";
import { pickEmptyIntent } from "./intent";

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function render(node: React.ReactNode, locale: "fa" | "en" = "fa") {
    act(() => {
        root.render(
            <NextIntlClientProvider locale={locale} messages={locale === "fa" ? fa : en} timeZone="Asia/Tehran">
                {node}
            </NextIntlClientProvider>,
        );
    });
}

describe("illustration registry", () => {
    it("has a drawing for every name and nothing else", () => {
        expect(Object.keys(EMPTY_ILLUSTRATIONS).sort()).toEqual([...EMPTY_ILLUSTRATION_NAMES].sort());
    });

    it.each(EMPTY_ILLUSTRATION_NAMES)("%s renders a decorative, text-free, token-coloured svg", (name) => {
        render(<EmptyIllustration name={name} />);
        const svg = container.querySelector("svg");
        expect(svg?.getAttribute("aria-hidden")).toBe("true");
        expect(svg?.getAttribute("data-illustration")).toBe(name);
        expect(svg?.querySelector("text")).toBeNull();
        const markup = svg?.outerHTML ?? "";
        expect(markup).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
        expect(svg?.querySelectorAll("path, rect, circle, ellipse").length).toBeGreaterThan(3);
    });

    it("keeps the violet tint for first use only", () => {
        render(<EmptyIllustration name="orders" accent={false} />);
        expect(container.innerHTML).not.toContain("illo-accent");
        render(<EmptyIllustration name="orders" />);
        expect(container.innerHTML).toContain("fill-illo-accent");
    });
});

describe("pickEmptyIntent", () => {
    it("lets filters win, then good news, then first use", () => {
        expect(pickEmptyIntent({ filtered: true, allClear: true })).toBe("no-results");
        expect(pickEmptyIntent({ filtered: false, allClear: true })).toBe("all-clear");
        expect(pickEmptyIntent({ filtered: false })).toBe("first-use");
    });
});

describe("resolveGridEmpty (DataTable's empty state)", () => {
    const clear = { label: "Clear filters", onClick: () => undefined };
    const create = { label: "Add product", href: "/products/new" };
    const base = {
        illustration: "products" as const,
        emptyCopy: { title: "No products yet" },
        filteredCopy: { title: "No products match" },
        clearAction: clear,
        emptyAction: create,
    };

    it("chooses no-results with the chips and Clear filters first when filters are set", () => {
        const chips = [{ key: "q", label: "lamp", onRemove: () => undefined }];
        const out = resolveGridEmpty({ ...base, filtered: true, filters: chips });
        expect(out.intent).toBe("no-results");
        expect(out.title).toBe("No products match");
        expect(out.filters).toBe(chips);
        expect(out.primaryAction).toBe(clear);
    });

    it("chooses first use with the create action when nothing is filtered", () => {
        const out = resolveGridEmpty({ ...base, filtered: false });
        expect(out.intent).toBe("first-use");
        expect(out.primaryAction).toBe(create);
        expect(out.filters).toBeUndefined();
    });

    it("offers no action on an all-clear list", () => {
        const out = resolveGridEmpty({ ...base, filtered: false, allClear: true });
        expect(out.intent).toBe("all-clear");
        expect(out.primaryAction).toBeUndefined();
        expect(out.secondaryAction).toBeUndefined();
    });
});

describe("EmptyState", () => {
    it("renders the drawing, copy and a real link action for first use", () => {
        render(
            <EmptyState
                size="page"
                illustration="products"
                title="کاتالوگ شما هنوز خالی است"
                action={{ label: "افزودن محصول", href: "/products/new" }}
            />,
        );
        const root = container.querySelector("[data-slot=empty-state]");
        expect(root?.getAttribute("data-intent")).toBe("first-use");
        expect(container.querySelector("svg[data-illustration=products]")).not.toBeNull();
        expect(container.querySelector("a")?.getAttribute("href")).toBe("/products/new");
        expect(container.textContent).toContain("افزودن محصول");
    });

    it("names each filter as a removable chip in a no-results state", () => {
        const onRemove = vi.fn();
        render(
            <EmptyState
                intent="no-results"
                illustration="orders"
                title="سفارشی پیدا نشد"
                filters={[{ key: "status", label: "لغو شده", onRemove }]}
            />,
        );
        const remove = container.querySelector<HTMLButtonElement>("button[aria-label]");
        expect(remove?.getAttribute("aria-label")).toBe(fa.EmptyState.removeFilter);
        act(() => remove?.click());
        expect(onRemove).toHaveBeenCalledOnce();
    });

    it("never renders a filled primary button", () => {
        render(
            <EmptyState
                title="x"
                action={{ label: "a", onClick: () => undefined }}
                secondaryAction={{ label: "b", href: "/b" }}
            />,
        );
        expect(container.innerHTML).not.toContain("bg-primary");
    });

    it("drops the drawing at inline size", () => {
        render(<EmptyState size="inline" illustration="search" title="x" />);
        expect(container.querySelector("svg[data-illustration]")).toBeNull();
    });
});
