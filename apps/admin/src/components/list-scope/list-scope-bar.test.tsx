import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ActiveFilterChips } from "#/components/ui/data-grid/data-table-toolbar";

import { ListScopeBar, ScopeMedia } from "./list-scope-bar";

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, prefetch: _prefetch, ...props }: { children: ReactNode; href: string; prefetch?: boolean }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));

vi.mock("next-intl", () => ({
    useTranslations: () => (key: string) => key,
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

describe("ListScopeBar", () => {
    function renderBar(props: Partial<Parameters<typeof ListScopeBar>[0]> = {}) {
        const onClear = vi.fn();
        act(() =>
            root.render(
                <ListScopeBar
                    label="محصول"
                    name="آیکون لایت گیم لند"
                    href="/products/1133"
                    hrefLabel="باز کردن محصول آیکون لایت گیم لند"
                    media={<ScopeMedia src="https://cdn.test/thumb.webp" />}
                    summary="۲۰ دیدگاه"
                    clearLabel="نمایش همهٔ دیدگاه‌ها"
                    onClear={onClear}
                    {...props}
                />,
            ),
        );
        return onClear;
    }

    it("names the scope as a labelled region: kind, record, thumbnail and the scoped total", () => {
        renderBar();
        const region = container.querySelector("section");
        expect(region?.getAttribute("aria-label")).toBe("محصول");
        expect(region?.textContent).toContain("آیکون لایت گیم لند");
        expect(region?.textContent).toContain("۲۰ دیدگاه");
        expect(region?.querySelector("img")?.getAttribute("src")).toBe("https://cdn.test/thumb.webp");
    });

    it("links the record name back to the record", () => {
        renderBar();
        const link = container.querySelector("a");
        expect(link?.getAttribute("href")).toBe("/products/1133");
        expect(link?.getAttribute("aria-label")).toBe("باز کردن محصول آیکون لایت گیم لند");
        expect(link?.textContent).toBe("آیکون لایت گیم لند");
    });

    it("«نمایش همه» clears the scope", () => {
        const onClear = renderBar();
        const button = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("نمایش همهٔ دیدگاه‌ها"));
        expect(button).toBeDefined();
        act(() => button!.click());
        expect(onClear).toHaveBeenCalledTimes(1);
    });

    it("holds the name's place while the record loads, and leaves the total out until it is known", () => {
        renderBar({ name: undefined, summary: undefined });
        expect(container.querySelector("a")).toBeNull();
        expect(container.querySelector('[data-slot="skeleton"], .animate-pulse')).not.toBeNull();
        expect(container.textContent).not.toContain("·");
    });

    it("renders an icon tile when the record has no image", () => {
        act(() => root.render(<ScopeMedia src={null} icon={<svg data-testid="icon" />} />));
        expect(container.querySelector("img")).toBeNull();
        expect(container.querySelector('[data-testid="icon"]')).not.toBeNull();
    });
});

describe("ActiveFilterChips (the toolbar's chip row)", () => {
    it("renders one removable chip per active filter, each removing only itself", () => {
        const removeRating = vi.fn();
        const removeVerified = vi.fn();
        act(() =>
            root.render(
                <ActiveFilterChips
                    chips={[
                        { key: "rating:5", label: "امتیاز: ۵", onRemove: removeRating },
                        { key: "toggle:verified", label: "خرید تأییدشده", onRemove: removeVerified },
                    ]}
                />,
            ),
        );
        const chips = container.querySelectorAll("li");
        expect(chips).toHaveLength(2);
        act(() => chips[0]!.querySelector("button")!.click());
        expect(removeRating).toHaveBeenCalledTimes(1);
        expect(removeVerified).not.toHaveBeenCalled();
    });

    it("offers «پاک کردن همه» once two or more filters are on", () => {
        const clearAll = vi.fn();
        const chip = (key: string) => ({ key, label: key, onRemove: () => {} });
        act(() => root.render(<ActiveFilterChips chips={[chip("a")]} onClearAll={clearAll} clearAllLabel="پاک کردن همه" />));
        expect(container.textContent).not.toContain("پاک کردن همه");
        act(() =>
            root.render(<ActiveFilterChips chips={[chip("a"), chip("b")]} onClearAll={clearAll} clearAllLabel="پاک کردن همه" />),
        );
        const button = [...container.querySelectorAll("button")].find((b) => b.textContent === "پاک کردن همه");
        act(() => button!.click());
        expect(clearAll).toHaveBeenCalledTimes(1);
    });

    it("renders nothing with no filters, so an unfiltered toolbar stays one row", () => {
        act(() => root.render(<ActiveFilterChips chips={[]} />));
        expect(container.innerHTML).toBe("");
    });
});
