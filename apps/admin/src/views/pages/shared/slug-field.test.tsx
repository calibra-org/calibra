import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SlugState } from "#/lib/pages/page-helpers";
import { TestShop } from "#/test/shop-fixture";

import en from "../../../../messages/en.json";

import { SlugField } from "./slug-field";

vi.mock("#/lib/i18n/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The page address field: normalized while typing (Persian letters kept, Arabic forms folded, a
 * trailing dash kept for the next word), a live address preview, and the server's debounced verdict
 * reported up so the form can hold Save.
 */
let container: HTMLDivElement;
let root: Root;
let requested: URL[];
let verdict: { available: boolean; reason: string | null };
let states: SlugState["kind"][];

beforeEach(() => {
    requested = [];
    states = [];
    verdict = { available: true, reason: null };
    vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string) => {
            const url = new URL(input, "http://admin.test");
            requested.push(url);
            const body = { slug: url.searchParams.get("slug"), ...verdict };
            return new Response(JSON.stringify({ data: body }), { status: 200, headers: { "content-type": "application/json" } });
        }),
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

function Harness({
    initial,
    current,
    pageId,
    variant,
}: {
    initial: string;
    current?: string;
    pageId?: number;
    variant?: "default" | "compact";
}) {
    const [value, setValue] = useState(initial);
    return (
        <SlugField
            value={value}
            onChange={setValue}
            current={current}
            pageId={pageId}
            variant={variant}
            onStateChange={(state) => states.push(state.kind)}
        />
    );
}

async function mount(props: { initial: string; current?: string; pageId?: number; variant?: "default" | "compact" }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tehran">
                <QueryClientProvider client={client}>
                    <TestShop>
                        <Harness {...props} />
                    </TestShop>
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
}

function input(): HTMLInputElement {
    return container.querySelector<HTMLInputElement>("[data-testid=page-slug-input]")!;
}

async function type(value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
        setter.call(input(), value);
        input().dispatchEvent(new Event("input", { bubbles: true }));
    });
}

async function settle() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 450));
    });
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

function stateText(): string {
    return container.querySelector("[data-testid=page-slug-state]")?.textContent ?? "";
}

describe("SlugField", () => {
    it("normalizes Persian input as it is typed and previews the address", async () => {
        await mount({ initial: "" });
        await type("درباره ي ما ");
        expect(input().value).toBe("درباره-ی-ما-");
        await settle();
        expect(container.textContent).toContain("/pages/درباره-ی-ما");
        expect(requested.at(-1)?.searchParams.get("slug")).toBe("درباره-ی-ما");
        expect(stateText()).toBe(en.Pages.slug.state.available);
        expect(states.at(-1)).toBe("available");
    });

    it("says when another page holds the address, and reports it up", async () => {
        verdict = { available: false, reason: "taken" };
        await mount({ initial: "" });
        await type("Contact");
        await settle();
        expect(input().value).toBe("contact");
        expect(stateText()).toBe(en.Pages.slug.state.taken);
        expect(states.at(-1)).toBe("taken");
    });

    it("refuses an all-digit slug locally, without asking the server", async () => {
        await mount({ initial: "" });
        await type("2024");
        await settle();
        expect(stateText()).toBe(en.Pages.slug.state.invalid);
        expect(requested).toHaveLength(0);
        expect(states.at(-1)).toBe("invalid");
    });

    it("does not check the page's own saved slug, and passes the page id for others", async () => {
        await mount({ initial: "about", current: "about", pageId: 7 });
        await settle();
        expect(requested).toHaveLength(0);
        expect(stateText()).toBe("");
        await type("about-us");
        await settle();
        expect(requested.at(-1)?.searchParams.get("page_id")).toBe("7");
    });

    it("the compact variant keeps the label for screen readers only and drops the address preview", async () => {
        await mount({ initial: "summer", current: "summer", variant: "compact" });
        expect(container.querySelector("label")?.className).toContain("sr-only");
        expect(container.querySelector("[data-testid=slug-preview]")).toBeNull();
        expect(container.querySelector<HTMLInputElement>("[data-testid=page-slug-input]")?.value).toBe("summer");
    });

    it("the default variant shows its label and the address preview", async () => {
        await mount({ initial: "summer", current: "summer" });
        expect(container.querySelector("label")?.className ?? "").not.toContain("sr-only");
        expect(container.querySelector("[data-testid=slug-preview]")?.textContent).toContain("/pages/summer");
    });
});
