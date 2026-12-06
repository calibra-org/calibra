import type { LinkSearchResult, LinkTarget, LinkValue } from "@raayti/links";
import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestShop } from "#/test/shop-fixture";

import en from "../../../messages/en.json";

import { LinkPickerPanel } from "./link-picker-panel";

/** The shared empty state can render a locale-aware link; the panel test has no Next router. */
vi.mock("#/lib/i18n/navigation", () => ({
    Link: (props: { href: string; children: React.ReactNode }) => <a href={props.href}>{props.children}</a>,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function categoryTarget(id: number, label: string, hasChildren = false): LinkTarget {
    return {
        key: `category:${id}`,
        kind: "category",
        link: { v: 1, kind: "category", id },
        label,
        secondary: null,
        path: `/category/c${id}`,
        thumbnail: null,
        published: true,
        has_children: hasChildren,
    };
}

const SUGGEST: LinkSearchResult = {
    mode: "suggest",
    results: [categoryTarget(1, "Phones", true), categoryTarget(2, "Laptops")],
    trail: [],
};

const BROWSE: LinkSearchResult = {
    mode: "browse",
    results: [categoryTarget(3, "Android phones")],
    trail: [categoryTarget(1, "Phones", true)],
};

let container: HTMLDivElement;
let root: Root;
let requested: string[];

beforeEach(() => {
    requested = [];
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
            requested.push(url);
            const body = url.includes("parent=1") ? BROWSE : SUGGEST;
            return new Response(JSON.stringify({ data: body }), { status: 200, headers: { "content-type": "application/json" } });
        }),
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    window.localStorage.clear();
});

async function mount(onPick: (link: LinkValue, target: LinkTarget | null) => void, onClose = () => {}) {
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="en" messages={en}>
                <TestShop>
                    <LinkPickerPanel value={null} onPick={onPick} onClose={onClose} />
                </TestShop>
            </NextIntlClientProvider>,
        );
    });
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

function input(): HTMLInputElement {
    return container.querySelector('input[role="combobox"]') as HTMLInputElement;
}

async function press(key: string) {
    await act(async () => {
        input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

async function type(value: string) {
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(input(), value);
        input().dispatchEvent(new Event("input", { bubbles: true }));
    });
}

describe("LinkPickerPanel", () => {
    it("lists suggestions as a grouped listbox and highlights the first option", async () => {
        await mount(() => {});
        expect(requested[0]).toBe("/api/admin/aurora/links/search");
        const options = container.querySelectorAll('[role="option"]');
        expect([...options].map((option) => option.textContent)).toEqual([
            expect.stringContaining("Phones"),
            expect.stringContaining("Laptops"),
        ]);
        expect(input().getAttribute("aria-activedescendant")).toBe(options[0]!.id);
        expect(container.querySelector('[role="group"]')?.textContent).toContain(en.LinkPicker.sections.categories);
    });

    it("moves with the arrow keys and picks with Enter", async () => {
        const onPick = vi.fn();
        await mount(onPick);
        await press("ArrowDown");
        await press("Enter");
        expect(onPick).toHaveBeenCalledWith({ v: 1, kind: "category", id: 2 }, expect.objectContaining({ label: "Laptops" }));
    });

    it("drills into a category with the forward arrow and offers the parent itself", async () => {
        await mount(() => {});
        await press("ArrowRight");
        expect(requested.at(-1)).toContain("parent=1");
        expect(container.querySelector("nav")?.textContent).toContain("Phones");
        const first = container.querySelector('[role="option"]');
        expect(first?.textContent).toContain("Link to “Phones” itself");
    });

    it("closes on Escape", async () => {
        const onClose = vi.fn();
        await mount(() => {}, onClose);
        await press("Escape");
        expect(onClose).toHaveBeenCalled();
    });

    it("switches the kind filter with Tab", async () => {
        await mount(() => {});
        await press("Tab");
        expect(container.querySelector('[aria-pressed="true"]')?.textContent).toBe(en.LinkPicker.filters.products);
        expect(requested.at(-1)).toContain("kinds=product");
    });

    it("remembers a pick and lists it under the recents next time", async () => {
        await mount(() => {});
        await press("Enter");
        act(() => root.unmount());
        root = createRoot(container);
        await mount(() => {});
        const groups = [...container.querySelectorAll('[role="group"]')].map((group) => group.textContent);
        expect(groups[0]).toContain(en.LinkPicker.sections.recent);
        expect(groups[0]).toContain("Phones");
    });

    it("offers a pasted external address, warning when it is not https", async () => {
        const onPick = vi.fn();
        await mount(onPick);
        const calls = requested.length;
        await type("http://example.com/a");
        expect(requested.length).toBe(calls);
        expect(container.textContent).toContain(en.LinkPicker.paste.external);
        expect(container.textContent).toContain("https");
        await press("Enter");
        expect(onPick).toHaveBeenCalledWith(
            expect.objectContaining({ kind: "url", href: "http://example.com/a" }),
            expect.objectContaining({ label: "example.com/a" }),
        );
    });
});
