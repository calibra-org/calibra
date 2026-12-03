import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fa from "../../../messages/fa.json";

import { ActivityFeed, type ActivityItem } from "./activity-feed";
import { RecordStats } from "./record-stats";

const toasts = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock("#/components/ui/toast", () => ({ toast: toasts }));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

let container: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                {node}
            </NextIntlClientProvider>,
        ),
    );
}

async function flush() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

function items(count: number): ActivityItem[] {
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    const base = noon.getTime();
    return Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        at: new Date(base - i * 60_000).toISOString(),
        actor: i % 2 === 0 ? { kind: "user" as const, name: "مریم" } : { kind: "system" as const },
        kind: i % 3 === 0 ? "note" : "status",
        title: `row ${i + 1}`,
    }));
}

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    toasts.add.mockReset();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const rows = () => [...container.querySelectorAll("[data-slot=activity-title]")].map((el) => el.textContent);

describe("ActivityFeed", () => {
    it("shows the 10 newest under a day header with actors, then «نمایش همه (N)»", () => {
        render(<ActivityFeed items={items(14)} />);
        expect(rows()).toHaveLength(10);
        expect(rows()[0]).toBe("row 1");
        expect(container.querySelector("h3")?.textContent).toBe("امروز");
        expect(container.textContent).toContain("توسط مریم");
        expect(container.textContent).toContain("سیستم");
        const more = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("نمایش همه"))!;
        expect(more.textContent).toBe("نمایش همه (۱۴)");
        act(() => more.click());
        expect(rows()).toHaveLength(14);
    });

    it("says so in one sentence when empty", () => {
        render(<ActivityFeed items={[]} />);
        expect(container.textContent).toContain("هنوز فعالیتی ثبت نشده");
    });

    it("filters by the segmented control", () => {
        render(
            <ActivityFeed
                items={items(6)}
                filters={[
                    { value: "all", label: "همه", match: () => true },
                    { value: "notes", label: "یادداشت‌ها", match: (item) => item.kind === "note" },
                ]}
            />,
        );
        expect(rows()).toHaveLength(6);
        const notes = [...container.querySelectorAll("[data-slot=segmented-control-item]")].find(
            (el) => el.textContent === "یادداشت‌ها",
        ) as HTMLElement;
        act(() => notes.click());
        expect(rows()).toEqual(["row 1", "row 4"]);
    });

    it("submits the composer with ⌘Enter and the chosen segment, and keeps the text on failure", async () => {
        const onSubmit = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("nope"));
        render(
            <ActivityFeed
                items={[]}
                composer={{
                    onSubmit,
                    segments: [
                        { value: "internal", label: "یادداشت داخلی" },
                        { value: "customer", label: "پیام به مشتری" },
                    ],
                }}
            />,
        );
        const textarea = container.querySelector("textarea")!;
        const setText = (value: string) => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
            act(() => {
                setter?.call(textarea, value);
                textarea.dispatchEvent(new Event("input", { bubbles: true }));
            });
        };
        const submit = () =>
            act(() => {
                textarea.dispatchEvent(
                    new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true, cancelable: true }),
                );
            });

        setText("بسته آماده است");
        submit();
        await flush();
        expect(onSubmit).toHaveBeenCalledWith("بسته آماده است", "internal");
        expect(textarea.value).toBe("");

        setText("دوباره");
        submit();
        await flush();
        expect(textarea.value).toBe("دوباره");
        expect(toasts.add).toHaveBeenCalledWith(expect.objectContaining({ title: "ثبت یادداشت انجام نشد" }));
    });
});

describe("RecordStats", () => {
    it("renders label, value and context per stat, and the same cells while loading", () => {
        const stats = [
            { label: "دفعات استفاده", value: "۴۷", context: "۳ بار در ۷ روز اخیر" },
            { label: "آخرین استفاده", value: "دیروز", context: "۱ آذر", href: "/orders" },
            { label: "فروش", value: "۱۲ میلیون", context: "بدون لغوشده‌ها", tone: "success" as const },
        ];
        render(<RecordStats items={stats} />);
        const cells = container.querySelector("[data-slot=record-stats]")!.children;
        expect(cells).toHaveLength(3);
        expect(cells[0]?.textContent).toBe("دفعات استفاده۴۷۳ بار در ۷ روز اخیر");
        expect(cells[1]?.tagName).toBe("A");
        expect(cells[2]?.className).toContain("col-span-2");

        render(<RecordStats items={stats} isLoading />);
        const loading = container.querySelector("[data-slot=record-stats]")!;
        expect(loading.getAttribute("aria-busy")).toBe("true");
        expect(loading.children).toHaveLength(3);
        expect(loading.querySelector("a")).toBeNull();
    });
});
