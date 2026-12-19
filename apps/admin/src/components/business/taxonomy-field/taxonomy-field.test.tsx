import { NextIntlClientProvider } from "next-intl";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fa from "../../../../messages/fa.json";

import type { TaxonomyId, TaxonomyNode } from "./taxonomy-model";
import type { TaxonomySource } from "./taxonomy-sources";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

/** Base UI waits on running animations before it unmounts a popup; jsdom has none. */
Element.prototype.getAnimations ??= () => [];

const toasts = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock("#/components/ui/toast", () => ({ toast: toasts }));
const openSheet = vi.hoisted(() => vi.fn());
vi.mock("#/views/products/_taxonomy-shared/taxonomy-detail-sheet-definition", () => ({
    taxonomyDetailSheet: {
        useOpen: () => openSheet,
        entry: (target: { kind: string; id: number }) => ({ sheet: "taxonomy.detail", entity: `${target.kind}:${target.id}` }),
    },
}));
vi.mock("#/lib/sheets", async () => {
    const { sheetsHref } = await import("@raayti/shared/routes");
    return { useSheetNavigation: () => ({ href: (entry: { sheet: string; entity: string }) => sheetsHref([entry]) }) };
});

const { TaxonomyField } = await import("./taxonomy-field");

const categories: TaxonomyNode[] = [
    { id: 1, name: "کامپیوتر", parentId: null, count: 40 },
    { id: 2, name: "شبکه", parentId: 1, count: 12 },
    { id: 3, name: "مودم", parentId: 2, count: 9 },
    { id: 4, name: "کابل", parentId: null, count: 3 },
];
const tags: TaxonomyNode[] = [
    { id: 10, name: "پرفروش", count: 4 },
    { id: 11, name: "جدید", count: 25 },
];

function source(overrides: Partial<TaxonomySource> = {}): TaxonomySource {
    return { kind: "category", nodes: categories, isPending: false, sheetKind: "category", ...overrides };
}

let container: HTMLDivElement;
let root: Root;
let changes: TaxonomyId[][];

beforeEach(() => {
    changes = [];
    openSheet.mockReset();
    toasts.add.mockReset();
    container = document.createElement("div");
    container.dir = "rtl";
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
});

/** A controlled multi field that records every `onChange`. */
function Multi({ initial, src, linkToSheet = true }: { initial: TaxonomyId[]; src: TaxonomySource; linkToSheet?: boolean }) {
    const [value, setValue] = useState<TaxonomyId[]>(initial);
    return (
        <TaxonomyField
            source={src}
            label="دسته‌بندی‌ها"
            value={value}
            linkToSheet={linkToSheet}
            onChange={(next) => {
                changes.push(next);
                setValue(next);
            }}
        />
    );
}

/** A controlled multi field with a primary term (a post's categories). */
function WithPrimary({ initial, primary, starred = true }: { initial: TaxonomyId[]; primary: TaxonomyId; starred?: boolean }) {
    const [value, setValue] = useState<TaxonomyId[]>(initial);
    const [primaryId, setPrimaryId] = useState<TaxonomyId>(primary);
    return (
        <TaxonomyField
            source={source()}
            label="دسته‌بندی‌ها"
            value={value}
            onChange={setValue}
            primaryId={primaryId}
            onPrimaryChange={
                starred
                    ? (next) => {
                          changes.push([next]);
                          setPrimaryId(next);
                      }
                    : undefined
            }
        />
    );
}

function render(node: React.ReactNode) {
    act(() => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                {node}
            </NextIntlClientProvider>,
        );
    });
}

const chips = () => [...container.querySelectorAll<HTMLElement>('[data-slot="taxonomy-chip"]')];
const button = (name: string) =>
    [...container.querySelectorAll("button")].find((element) => element.textContent?.trim() === name) as
        | HTMLButtonElement
        | undefined;

async function flush() {
    for (let i = 0; i < 4; i += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
        });
    }
}

function key(target: Element, name: string) {
    act(() => {
        target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
    });
}

describe("TaxonomyField", () => {
    it("shows each chosen category with its path, the leaf last, and a count", () => {
        render(<Multi initial={[3, 4]} src={source()} />);
        expect(chips().map((chip) => chip.textContent)).toEqual(["کامپیوتر › شبکه›مودم", "کابل"]);
        expect(chips()[0]?.getAttribute("title")).toBe("کامپیوتر › شبکه › مودم");
        expect(container.textContent).toContain("۲ مورد");
    });

    it("links each chip to its detail sheet and opens it in place on a plain click", () => {
        render(<Multi initial={[3]} src={source()} />);
        const link = chips()[0]?.querySelector("a") as HTMLAnchorElement;
        expect(link.getAttribute("href")).toBe("?sheets=taxonomy.detail~category:3");
        expect(link.hasAttribute("data-sheet-link")).toBe(true);
        expect(link.getAttribute("aria-label")).toBe("کامپیوتر › شبکه › مودم، باز کردن جزئیات");
        act(() => link.click());
        expect(openSheet).toHaveBeenCalledWith({ kind: "category", id: 3 });
    });

    it("renders plain chips without a link when linkToSheet is off", () => {
        render(<Multi initial={[3]} src={source()} linkToSheet={false} />);
        expect(chips()[0]?.querySelector("a")).toBeNull();
    });

    it("removes a chip with its × and announces it", () => {
        render(<Multi initial={[3, 4]} src={source()} />);
        act(() => (container.querySelector('button[aria-label="حذف مودم"]') as HTMLButtonElement).click());
        expect(changes.at(-1)).toEqual([4]);
        expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe("«مودم» حذف شد");
    });

    it("walks the chips with the arrows (RTL) and removes the focused one with Backspace, focus moving back", async () => {
        render(<Multi initial={[1, 3, 4]} src={source()} />);
        const links = () => [...container.querySelectorAll<HTMLElement>("[data-chip-focus]")];
        act(() => links()[0]?.focus());
        key(links()[0] as Element, "ArrowLeft");
        expect(document.activeElement).toBe(links()[1]);
        key(links()[1] as Element, "Backspace");
        await flush();
        expect(changes.at(-1)).toEqual([1, 4]);
        expect(document.activeElement).toBe(links()[0]);
        key(links()[0] as Element, "Delete");
        await flush();
        expect(changes.at(-1)).toEqual([4]);
        expect(document.activeElement?.textContent).toContain("کابل");
    });

    it("offers «پاک کردن همه» from two values, in the header", () => {
        render(<Multi initial={[3]} src={source()} />);
        expect(button("پاک کردن همه")).toBeUndefined();
        render(<Multi key="two" initial={[3, 4]} src={source()} />);
        act(() => button("پاک کردن همه")?.click());
        expect(changes.at(-1)).toEqual([]);
    });

    it("shows the helper and the add button while empty", () => {
        render(<Multi initial={[]} src={source()} />);
        expect(container.textContent).toContain("دسته‌بندی‌ها مسیر محصول در فروشگاه را می‌سازند.");
        expect(button("افزودن دسته‌بندی")).toBeDefined();
        expect(chips()).toHaveLength(0);
    });

    it("holds one skeleton chip per value while names load, never an id", () => {
        render(<Multi initial={[3, 4]} src={source({ nodes: [], isPending: true })} />);
        expect(container.querySelector('[aria-busy="true"]')?.children).toHaveLength(2);
        expect(container.textContent).not.toMatch(/#?\b3\b/);
    });

    it("folds a long selection behind «+N مورد دیگر»", () => {
        const many = Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, name: `برچسب ${i}` }));
        render(<Multi initial={many.map((node) => node.id)} src={source({ kind: "tag", nodes: many, sheetKind: "tag" })} />);
        expect(chips()).toHaveLength(12);
        act(() => button("۸ مورد دیگر")?.click());
        expect(chips()).toHaveLength(20);
    });

    it("single mode: one chip, «تغییر برند», and the × clears to null", () => {
        let value: TaxonomyId | null = 7;
        const brands: TaxonomyNode[] = [{ id: 7, name: "سونی", imageUrl: "https://cdn.test/sony.png" }];
        render(
            <TaxonomyField
                source={{ kind: "brand", nodes: brands, isPending: false, sheetKind: "brand" }}
                label="برند"
                mode="single"
                value={value}
                onChange={(next) => {
                    value = next;
                }}
            />,
        );
        expect(chips()).toHaveLength(1);
        expect(chips()[0]?.querySelector("img")?.getAttribute("src")).toBe("https://cdn.test/sony.png");
        expect(button("تغییر برند")).toBeDefined();
        expect(button("پاک کردن همه")).toBeUndefined();
        act(() => (container.querySelector('button[aria-label="حذف سونی"]') as HTMLButtonElement).click());
        expect(value).toBeNull();
    });

    it("free entry: a pasted comma list adds existing tags and creates the rest, in order", async () => {
        const create = vi.fn(async (name: string) => ({ id: 500 + name.length, name }));
        render(<Multi initial={[10]} src={source({ kind: "tag", nodes: tags, sheetKind: "tag", create })} />);
        act(() => button("افزودن برچسب")?.click());
        await flush();
        const input = document.querySelector<HTMLInputElement>('[data-slot="taxonomy-picker"] input');
        expect(input).not.toBeNull();
        const paste = new Event("paste", { bubbles: true, cancelable: true });
        Object.assign(paste, { clipboardData: { getData: () => "جدید، نو، پرفروش" } });
        act(() => {
            input?.dispatchEvent(paste);
        });
        await flush();
        expect(create).toHaveBeenCalledTimes(1);
        expect(create).toHaveBeenCalledWith("نو");
        expect(changes.at(-1)).toEqual([10, 11, 502]);
    });

    it("stars the primary term once two or more are chosen, and a click on another star moves it", () => {
        render(<WithPrimary initial={[3, 4]} primary={3} />);
        const star = (id: number) => container.querySelector<HTMLButtonElement>(`[data-testid="taxonomy-primary-${id}"]`);
        expect(star(3)?.getAttribute("aria-pressed")).toBe("true");
        expect(star(4)?.getAttribute("aria-pressed")).toBe("false");
        expect(star(4)?.getAttribute("aria-label")).toContain("کابل");
        act(() => star(4)?.click());
        expect(changes).toEqual([[4]]);
        expect(star(4)?.getAttribute("aria-pressed")).toBe("true");
        expect(star(3)?.getAttribute("aria-pressed")).toBe("false");
    });

    it("shows no star for a single term, or without onPrimaryChange", () => {
        render(<WithPrimary initial={[3]} primary={3} />);
        expect(container.querySelector('[data-testid^="taxonomy-primary-"]')).toBeNull();
        render(<WithPrimary initial={[3, 4]} primary={3} starred={false} />);
        expect(container.querySelector('[data-testid^="taxonomy-primary-"]')).toBeNull();
    });
});
