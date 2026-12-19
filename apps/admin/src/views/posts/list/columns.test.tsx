import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminPostSummary } from "#/lib/queries/posts";

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

vi.mock("next-intl", () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => "en",
}));

const { buildPostColumns } = await import("./columns");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The Posts row menu's storefront actions: «مشاهده در فروشگاه» opens the live post in a new tab and
 * shows only when the list gives the row a live address; «پیش‌نمایش» asks the list to open the draft
 * preview; a trashed row offers neither.
 */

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

const row = (overrides: Partial<AdminPostSummary> = {}) =>
    ({
        id: 5,
        slug: "guide",
        display_status: "published",
        deleted_at: null,
        pinned: false,
        reading_minutes: 4,
        scheduled_publish_at: null,
        readiness: { passed: 6, total: 6, missing: [] },
        ...overrides,
    }) as AdminPostSummary;

function columnsWith(onPreview = vi.fn(), storefrontUrl: (row: AdminPostSummary) => string | null = () => null) {
    return buildPostColumns({
        locale: "en",
        contentLocale: "fa",
        sort: undefined,
        onSort: vi.fn(),
        onHideColumn: vi.fn(),
        sortLabels: { asc: "asc", desc: "desc", hide: "hide" },
        t: (key) => key,
        canPublish: true,
        categoryName: () => undefined,
        storefrontUrl,
        addressUrl: (post) => `https://shop.example/blog/${post.slug}`,
        authorAvatar: () => null,
        onPreview,
        onDuplicate: vi.fn(),
        onPin: vi.fn(),
        onTrash: vi.fn(),
        onRestore: vi.fn(),
        onDelete: vi.fn(),
    });
}

async function openMenu(post: AdminPostSummary, liveUrl: string | null) {
    const onPreview = vi.fn();
    const storefrontUrl = vi.fn(() => liveUrl);
    const columns = columnsWith(onPreview, storefrontUrl);
    const actions = columns.find((column) => column.id === "actions")!;
    const Cell = actions.cell as (props: { row: { original: AdminPostSummary } }) => ReactNode;
    act(() => root.render(<>{Cell({ row: { original: post } })}</>));
    const trigger = document.body.querySelector<HTMLButtonElement>("[data-testid=post-row-menu]")!;
    await act(async () => {
        trigger.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
    return { onPreview, storefrontUrl };
}

const item = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid=${testId}]`);

describe("the posts row menu's storefront actions", () => {
    it("links a live post to its storefront page in a new tab", async () => {
        await openMenu(row(), "https://shop.example/blog/guide");
        const view = item("post-row-view");
        expect(view?.getAttribute("href")).toBe("https://shop.example/blog/guide");
        expect(view?.getAttribute("target")).toBe("_blank");
        expect(view?.getAttribute("rel")).toBe("noopener noreferrer");
        expect(view?.textContent).toContain("actions.viewOnStore");
    });

    it("hides «view on store» without a live address and still offers the preview", async () => {
        const { onPreview } = await openMenu(row({ display_status: "draft" }), null);
        expect(item("post-row-view")).toBeNull();
        const preview = item("post-row-preview");
        expect(preview).not.toBeNull();
        act(() => preview!.click());
        expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }));
    });

    it("offers neither in the trash", async () => {
        const { storefrontUrl } = await openMenu(
            row({ deleted_at: "2026-12-01T00:00:00Z", display_status: "trashed" }),
            "https://x",
        );
        expect(item("post-row-view")).toBeNull();
        expect(item("post-row-preview")).toBeNull();
        expect(storefrontUrl).not.toHaveBeenCalled();
    });
});

describe("the posts author column", () => {
    const renderAuthor = (post: AdminPostSummary) => {
        const author = columnsWith().find((column) => column.id === "author")!;
        const Cell = author.cell as (props: { row: { original: AdminPostSummary } }) => ReactNode;
        act(() => root.render(<>{Cell({ row: { original: post } })}</>));
        return container.textContent;
    };

    it("shows the row's own author name beside an initials avatar, for staff too (no team list needed)", () => {
        expect(renderAuthor(row({ author_user_id: 3, author_name: "سارا" }))).toMatch(/سارا$/);
        expect(container.querySelector("bdi")?.textContent).toBe("سارا");
    });

    it("is blank without an author or a name", () => {
        expect(renderAuthor(row({ author_user_id: null, author_name: null }))).toBe("");
        expect(renderAuthor(row({ author_user_id: 3, author_name: "" }))).toBe("");
    });
});

function renderCell(columnId: string, post: AdminPostSummary) {
    const column = columnsWith(vi.fn(), (target) =>
        target.display_status === "published" ? "https://shop.example/blog/guide" : null,
    ).find((candidate) => candidate.id === columnId)!;
    const Cell = column.cell as (props: { row: { original: AdminPostSummary } }) => ReactNode;
    act(() => root.render(<>{Cell({ row: { original: post } })}</>));
}

describe("the posts readiness column", () => {
    it("fills one cell per passing check and names the meter's count", () => {
        renderCell("readiness", row({ readiness: { passed: 4, total: 6, missing: ["noCategory", "noCover"] } }));
        const meter = container.querySelector<HTMLElement>("[data-testid=post-row-readiness]")!;
        expect(meter.dataset.passed).toBe("4");
        expect(meter.getAttribute("aria-label")).toBe("readiness.summary: readiness.items.noCover، readiness.items.noCategory");
        expect(meter.tabIndex).toBe(0);
        expect(meter.querySelectorAll(".bg-success")).toHaveLength(4);
        expect(meter.querySelectorAll(".bg-border")).toHaveLength(2);
    });

    it("is hidden by default and lists the failing checks in the meter's order", async () => {
        const { readinessMissing } = await import("./columns");
        expect(readinessMissing(row({ readiness: { passed: 4, total: 6, missing: ["noCategory", "noCover"] } }))).toEqual([
            "noCover",
            "noCategory",
        ]);
    });
});

describe("the posts reading-time column", () => {
    it("shows the live version's minutes, or a dash before the first publish", () => {
        renderCell("reading", row({ reading_minutes: 4 }));
        expect(container.textContent).toBe("table.readingMinutes");
        renderCell("reading", row({ reading_minutes: null, display_status: "draft" }));
        expect(container.textContent).toBe("—");
    });
});

describe("the posts row quick actions", () => {
    it("offers preview, view on store and copy on a live row", () => {
        renderCell("actions", row());
        expect(item("post-row-quick-preview")).not.toBeNull();
        expect(item("post-row-quick-view")?.getAttribute("href")).toBe("https://shop.example/blog/guide");
        expect(item("post-row-quick-copy")).not.toBeNull();
    });

    it("drops view on store on a draft and shows nothing in the trash", () => {
        renderCell("actions", row({ display_status: "draft" }));
        expect(item("post-row-quick-preview")).not.toBeNull();
        expect(item("post-row-quick-view")).toBeNull();
        renderCell("actions", row({ display_status: "trashed", deleted_at: "2026-12-01T00:00:00Z" }));
        expect(item("post-row-quick")).toBeNull();
    });
});

describe("the posts status column", () => {
    it("adds how soon a scheduled post goes live", () => {
        renderCell(
            "status",
            row({ display_status: "scheduled", scheduled_publish_at: new Date(Date.now() + 2 * 86_400_000).toISOString() }),
        );
        expect(item("post-row-scheduled-in")?.textContent).toMatch(/2 days|in 2/);
        renderCell("status", row());
        expect(item("post-row-scheduled-in")).toBeNull();
    });
});
