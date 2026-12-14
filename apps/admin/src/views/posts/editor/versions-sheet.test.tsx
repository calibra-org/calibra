import { NextIntlClientProvider } from "next-intl";
import { NuqsAdapter } from "nuqs/adapters/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminPostVersion, AdminPostVersionSummary } from "#/lib/queries/posts";
import { TestShop } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

/**
 * The versions sheet (blog spec §5.3): the timeline from the URL, a version's block diff against
 * the one before it or the draft, and restore for admins only.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};
Element.prototype.getAnimations ??= () => [];
window.matchMedia ??= (query: string) =>
    ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
    }) as unknown as MediaQueryList;

const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

function summary(number: number, overrides: Partial<AdminPostVersionSummary> = {}): AdminPostVersionSummary {
    return {
        id: number * 10,
        post_id: 7,
        number,
        source: "publish",
        restored_from_id: null,
        note: null,
        title: { fa: `نسخه ${number}` },
        published_by: { id: 1, name: "سارا" },
        published_at: "2026-12-10T08:00:00Z",
        reading_minutes: 1,
        word_count: number * 100,
        is_current: false,
        ...overrides,
    } as AdminPostVersionSummary;
}

const VERSIONS = [summary(2, { is_current: true, note: "اصلاح قیمت‌ها" }), summary(1)];

const calls = vi.hoisted(() => ({ version: [] as Array<[number | null, number | null, unknown]> }));

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("#/lib/queries/posts", () => ({
    usePostVersions: () => ({
        items: VERSIONS,
        isPending: false,
        isError: false,
        hasNextPage: false,
        isFetchingNextPage: false,
        fetchNextPage: vi.fn(),
        refetch: vi.fn(),
    }),
    usePreviousPostVersion: (_id: number | null, number: number | null) => ({
        data: number === 2 ? VERSIONS[1] : null,
        isError: false,
    }),
    usePostVersion: (id: number | null, versionId: number | null, compare: unknown) => {
        calls.version.push([id, versionId, compare]);
        if (id === null || versionId === null) return { data: undefined, isError: false };
        const base = VERSIONS.find((row) => row.id === versionId)!;
        const diff =
            compare === "draft"
                ? [{ kind: "same", before: p("a"), after: p("a") }]
                : [
                      { kind: "same", before: p("a"), after: p("a") },
                      { kind: "added", after: p("بند تازه") },
                  ];
        return {
            data: {
                ...base,
                document: { type: "doc", content: [p("a")] },
                compare: { against: compare, diff },
            } as unknown as AdminPostVersion,
            isError: false,
        };
    },
}));

const { postVersionsSheet } = await import("./versions-sheet-definition");

let container: HTMLDivElement;
let root: Root;

/**
 * The sheet definition loads its content once per module (`loadOnce`), so the first test used to pay
 * the cold import of the sheet and its diff view, plus the 300 ms cold-load spinner, inside its own
 * 5 s budget. In a batched run that import alone can pass 5 s; the timed-out test's render loop then
 * kept calling `act` into the next tests, which failed with it. Load it once, up front, with room.
 */
beforeAll(async () => {
    await postVersionsSheet.load();
}, 60_000);

beforeEach(() => {
    calls.version = [];
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
});

async function render(entity: string, props: { canRestore?: boolean; onRestore?: (id: number) => Promise<boolean> } = {}) {
    window.history.replaceState(null, "", `/posts/7?sheets=posts.versions~${entity}`);
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <NuqsAdapter>
                    <TestShop>
                        <postVersionsSheet.Host
                            postId={7}
                            canRestore={props.canRestore ?? true}
                            onRestore={props.onRestore ?? (async () => true)}
                        />
                    </TestShop>
                </NuqsAdapter>
            </NextIntlClientProvider>,
        );
    });
    for (let attempt = 0; attempt < 60; attempt += 1) {
        const ready =
            document.querySelector("[data-testid=post-version-row]") !== null ||
            document.querySelector("[data-testid^=post-version-diff]") !== null;
        if (ready) break;
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 15));
        });
    }
}

describe("PostVersionsSheet", () => {
    it("lists the versions newest first with the current one, the note and the word change", async () => {
        await render("all");
        const rows = [...document.querySelectorAll("[data-testid=post-version-row]")];
        expect(rows).toHaveLength(2);
        expect(rows[0]?.textContent).toContain("نسخهٔ ۲");
        expect(rows[0]?.textContent).toContain(fa.PostEditor.versions.current);
        expect(rows[0]?.textContent).toContain("اصلاح قیمت‌ها");
        expect(rows[0]?.textContent).toContain("+۱۰۰");
    });

    it("opens a version in the sheet's layer, with a way back to the timeline", async () => {
        await render("all");
        await act(async () => (document.querySelector("[data-testid=post-version-row]") as HTMLButtonElement).click());
        expect(new URLSearchParams(window.location.search).get("sheets")).toBe("posts.versions~20");
        for (let attempt = 0; attempt < 20 && document.querySelector("[data-testid=post-version-diff]") === null; attempt += 1) {
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 15));
            });
        }
        const all = [...document.querySelectorAll("button")].find((button) => button.textContent === fa.PostEditor.versions.all);
        await act(async () => {
            all?.click();
            await new Promise((resolve) => setTimeout(resolve, 60));
        });
        expect(new URLSearchParams(window.location.search).get("sheets")).toBe("posts.versions~all");
    });

    it("shows what a version changed against the one before it, then against the draft", async () => {
        await render("20");
        expect(calls.version).toContainEqual([7, 10, 20]);
        const diff = document.querySelector("[data-testid=post-version-diff]");
        expect(diff?.textContent).toContain("بند تازه");
        expect(diff?.querySelector("[data-diff=added]")).not.toBeNull();
        await act(async () => (document.querySelector("[data-testid=post-version-compare-draft]") as HTMLElement).click());
        expect(document.querySelector("[data-testid=post-version-diff-same]")?.textContent).toBe(
            fa.PostEditor.versions.diff.identical,
        );
    });

    it("offers restore on an older version to admins only", async () => {
        await render("10");
        expect(document.querySelector("[data-testid=post-version-restore]")).not.toBeNull();
        act(() => root.unmount());
        root = createRoot(container);
        await render("20");
        expect(document.querySelector("[data-testid=post-version-restore]")).toBeNull();
        act(() => root.unmount());
        root = createRoot(container);
        await render("10", { canRestore: false });
        expect(document.querySelector("[data-testid=post-version-restore]")).toBeNull();
    });

    it("restores after the confirm", async () => {
        const onRestore = vi.fn().mockResolvedValue(true);
        await render("10", { onRestore });
        await act(async () => (document.querySelector("[data-testid=post-version-restore]") as HTMLButtonElement).click());
        const confirm = [...document.querySelectorAll("button")].find(
            (button) => button.textContent === fa.PostEditor.versions.restoreConfirm,
        );
        await act(async () => {
            confirm?.click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(onRestore).toHaveBeenCalledWith(10);
    });
});
