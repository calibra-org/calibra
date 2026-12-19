import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminPostRelated, AdminPostSummary } from "#/lib/queries/posts";

import fa from "../../../../../messages/fa.json";

vi.mock("#/lib/queries/posts", async (original) => ({
    ...(await original<typeof import("#/lib/queries/posts")>()),
    useRelatedPostSearch: () => async () => [],
}));

const { RelatedPostsField, relatedCandidates, relatedFromSummary } = await import("./related-posts");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROW_HEIGHT = 36;

const related = (id: number, status: AdminPostRelated["display_status"] = "published"): AdminPostRelated => ({
    id,
    title: { fa: `نوشته ${id}` },
    slug: `post-${id}`,
    cover_url: null,
    display_status: status,
});

const summary = (id: number, status: AdminPostSummary["display_status"] = "published") =>
    ({ ...related(id), display_status: status, url_path: `/blog/post-${id}` }) as unknown as AdminPostSummary;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        const row = this.closest("[data-sortable-id]");
        const siblings = row?.parentElement ? Array.from(row.parentElement.children) : [];
        const top = (row === null ? 0 : siblings.indexOf(row)) * ROW_HEIGHT;
        return {
            x: 0,
            y: top,
            top,
            left: 0,
            right: 300,
            bottom: top + ROW_HEIGHT,
            width: 300,
            height: ROW_HEIGHT,
            toJSON: () => ({}),
        } as DOMRect;
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

function render(value: AdminPostRelated[], onChange = vi.fn(), disabled = false) {
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <RelatedPostsField postId={1} value={value} onChange={onChange} disabled={disabled} />
            </NextIntlClientProvider>,
        ),
    );
    return onChange;
}

async function key(target: HTMLElement, code: string) {
    await act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { code, key: code, bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

describe("relatedCandidates", () => {
    it("never offers the post itself, a post already picked or one in the trash", () => {
        const rows = [summary(1), summary(2), summary(3, "trashed"), summary(4, "draft"), summary(5)];
        expect(relatedCandidates(rows, 1, [5]).map((row) => row.id)).toEqual([2, 4]);
    });

    it("keeps what the editor lists of a chosen search row", () => {
        expect(relatedFromSummary(summary(9, "hidden"))).toEqual(related(9, "hidden"));
    });
});

describe("RelatedPostsField", () => {
    it("reads «خودکار» while empty and offers the add button", () => {
        render([]);
        expect(container.textContent).toContain("خودکار");
        expect(container.querySelector("[data-testid='post-related-add']")).not.toBeNull();
    });

    it("drags a pick one slot down with the keyboard and reports the new order", async () => {
        const onChange = render([related(2), related(3), related(4)]);
        const grip = container.querySelector("[data-sortable-id]")?.querySelector<HTMLElement>("button");
        expect(grip).not.toBeNull();
        grip!.focus();
        await key(grip!, "Space");
        await key(grip!, "ArrowDown");
        await key(grip!, "Space");
        expect(onChange).toHaveBeenCalledWith([related(3), related(2), related(4)]);
    });

    it("removes a pick, hides the add button at three and names a post that is not live", () => {
        const onChange = render([related(2), related(3, "draft"), related(4)]);
        expect(container.querySelector("[data-testid='post-related-add']")).toBeNull();
        expect(container.textContent).toContain(fa.Posts.status.draft);
        act(() => container.querySelector<HTMLButtonElement>("[data-testid='post-related-remove-3']")!.click());
        expect(onChange).toHaveBeenCalledWith([related(2), related(4)]);
    });

    it("is read-only when locked: no remove and no add", () => {
        render([related(2)], vi.fn(), true);
        expect(container.querySelector("[data-testid='post-related-remove-2']")).toBeNull();
        expect(container.querySelector("[data-testid='post-related-add']")).toBeNull();
    });
});
