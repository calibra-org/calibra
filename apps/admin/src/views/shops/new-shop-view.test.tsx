import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { reasonOf } from "#/test/button-reason";

import fa from "../../../messages/fa.json";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const create = vi.hoisted(() => ({ action: vi.fn() }));
vi.mock("#/lib/account-actions", () => ({ createShopAction: create.action }));
vi.mock("#/lib/i18n/navigation", () => {
    const Anchor = ({ children, href }: { children?: ReactNode; href: string }) => <a href={href}>{children}</a>;
    return { Link: Anchor, AccountLink: Anchor };
});
vi.mock("#/views/profile/contact-change", () => ({ ContactChange: () => <div data-testid="verify-phone" /> }));

const { NewShopView } = await import("./new-shop-view");

let container: HTMLDivElement;
let root: Root;
const verdicts: Record<string, unknown> = {
    "gol-mehr": { slug: "gol-mehr", available: false, reason: "taken", suggestions: ["gol-mehr-shop"] },
};

beforeEach(() => {
    vi.useFakeTimers();
    create.action.mockReset();
    create.action.mockResolvedValue({ ok: false, error: null });
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
            const slug = new URL(url, "http://admin.test").searchParams.get("slug")!;
            return Response.json(verdicts[slug] ?? { slug, available: true, reason: null, suggestions: [] });
        }),
    );
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function render(phoneVerified = true) {
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                <NewShopView locale="fa" meter={{ used: 1, max: 5 }} phoneVerified={phoneVerified} phone="09121112233" />
            </NextIntlClientProvider>,
        ),
    );
}

const field = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!;
const submit = () => container.querySelector<HTMLButtonElement>("button[type=submit]")!;

async function type(id: string, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
        setter.call(field(id), value);
        field(id).dispatchEvent(new Event("input", { bubbles: true }));
    });
    /** Twice: a taken address is replaced by its free variant, which is checked in turn. */
    for (let i = 0; i < 2; i += 1) await act(async () => vi.advanceTimersByTimeAsync(400));
}

describe("NewShopView", () => {
    it("fills a free address from the name and sends the kind and the samples choice", async () => {
        render();
        await act(async () => container.querySelector<HTMLButtonElement>("[data-testid=shop-kind-home]")!.click());
        await type("new-shop-name", "گل مهر");
        expect(field("new-shop-slug").value).toBe("gol-mehr-shop");
        expect(container.textContent).toContain(fa.NewShop.slug.adjusted);
        await act(async () => submit().click());
        const sent = create.action.mock.calls[0]![1] as FormData;
        expect(Object.fromEntries(sent)).toMatchObject({
            shop_kind: "home",
            with_samples: "1",
            name: "گل مهر",
            slug: "gol-mehr-shop",
        });
    });

    it("keeps an address the owner typed, says it is taken, and does not spend a try on it", async () => {
        render();
        await type("new-shop-name", "نرگس");
        await type("new-shop-slug", "gol-mehr");
        expect(field("new-shop-slug").value).toBe("gol-mehr");
        expect(container.textContent).toContain(fa.NewShop.slug.reasons.taken);
        await act(async () => submit().click());
        expect(create.action).not.toHaveBeenCalled();
        const suggestion = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "gol-mehr-shop")!;
        await act(async () => suggestion.click());
        expect(field("new-shop-slug").value).toBe("gol-mehr-shop");
    });

    it("skips the kind, and a second tap takes the choice back", async () => {
        render();
        const tile = container.querySelector<HTMLButtonElement>("[data-testid=shop-kind-food]")!;
        await act(async () => tile.click());
        expect(tile.getAttribute("aria-pressed")).toBe("true");
        await act(async () => tile.click());
        expect(container.querySelector<HTMLInputElement>("input[name=shop_kind]")!.value).toBe("");
    });

    it("asks for the mobile number first, and the button says so", () => {
        render(false);
        expect(container.querySelector("[data-testid=verify-phone]")).not.toBeNull();
        expect(reasonOf(submit())).toBe(fa.NewShop.phone.first);
    });
});
