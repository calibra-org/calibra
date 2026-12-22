import { NextIntlClientProvider } from "next-intl";
import { NuqsAdapter } from "nuqs/adapters/react";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminPostComment, AdminPostCommentDetail } from "#/lib/posts/comments";
import { reasonOf } from "#/test/button-reason";
import { TestShop } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

/**
 * The blog comment sheet: the thread in reading order with the opened comment marked, moderation
 * from the footer and the shop's reply.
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

const row = (overrides: Partial<AdminPostComment>): AdminPostComment => ({
    id: 1,
    post_id: 7,
    post: { id: 7, title: "راهنمای خرید گوشی", slug: "phone", url_path: "/blog/phone", comments_enabled: true },
    parent_id: null,
    parent_excerpt: null,
    customer_id: 3,
    author_user_id: null,
    author_name: "سارا",
    is_shop_reply: false,
    body: "باتری این مدل چقدر دوام دارد؟",
    status: "pending",
    likes_count: 2,
    dislikes_count: 0,
    reply_count: 1,
    edited_at: null,
    created_at: "2026-12-10T08:00:00Z",
    updated_at: "2026-12-10T08:00:00Z",
    ...overrides,
});

const DETAIL: AdminPostCommentDetail = {
    ...row({ id: 2, parent_id: 1, author_name: "رضا", body: "من هم همین سؤال را دارم", created_at: "2026-12-11T08:00:00Z" }),
    thread: [
        row({ id: 2, parent_id: 1, author_name: "رضا", body: "من هم همین سؤال را دارم", created_at: "2026-12-11T08:00:00Z" }),
        row({}),
    ],
};

const calls = vi.hoisted(() => ({ moderate: [] as unknown[], reply: [] as unknown[] }));

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, prefetch: _prefetch, ...props }: { children: ReactNode; href: string; prefetch?: boolean }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));
vi.mock("#/lib/queries/post-comments", () => ({
    usePostComment: (id: number | null) => ({ data: id === 2 ? DETAIL : undefined, isError: id !== 2 }),
    useModeratePostComment: () => ({
        isPending: false,
        mutateAsync: async (input: unknown) => {
            calls.moderate.push(input);
            return row({});
        },
    }),
    useReplyToPostComment: () => ({
        isPending: false,
        mutateAsync: async (input: unknown) => {
            calls.reply.push(input);
            return row({ id: 9, is_shop_reply: true });
        },
    }),
}));

const { postCommentSheet } = await import("./comment-sheet-definition");

let container: HTMLDivElement;
let root: Root;

beforeAll(async () => {
    await postCommentSheet.load();
}, 60_000);

beforeEach(() => {
    calls.moderate = [];
    calls.reply = [];
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
});

async function render(id: number) {
    window.history.replaceState(null, "", `/posts/comments?sheets=posts.comment~${id}`);
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <NuqsAdapter>
                    <TestShop>
                        <postCommentSheet.Host />
                    </TestShop>
                </NuqsAdapter>
            </NextIntlClientProvider>,
        );
    });
    for (let attempt = 0; attempt < 60; attempt += 1) {
        const ready =
            document.querySelector("[data-testid=post-comment-thread-item]") !== null ||
            document.querySelector("[data-testid=sheet-not-found]") !== null;
        if (ready) break;
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 15));
        });
    }
}

describe("PostCommentSheet", () => {
    /** First: a nuqs write from an earlier test's sheet can land after the next test sets its URL. */
    it("says so when the comment is gone", async () => {
        await render(404);
        for (let attempt = 0; attempt < 40 && document.querySelector("[data-testid=sheet-not-found]") === null; attempt += 1) {
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 15));
            });
        }
        expect(document.querySelector("[data-testid=sheet-not-found]")).not.toBeNull();
    });

    it("shows the thread root first and marks the opened reply", async () => {
        await render(2);
        const items = [...document.querySelectorAll("[data-testid=post-comment-thread-item]")];
        expect(items.map((item) => item.textContent?.includes("سارا"))).toEqual([true, false]);
        expect(items[1]?.getAttribute("aria-current")).toBe("true");
        expect(document.body.textContent).toContain("راهنمای خرید گوشی");
    });

    it("always shows a close button, and it closes the sheet", async () => {
        await render(2);
        const close = [...document.querySelectorAll("[role=dialog] button")].find(
            (button) => button.getAttribute("aria-label") === fa.PanelKit.close,
        ) as HTMLButtonElement;
        expect(close).toBeDefined();
        await act(async () => close.click());
        expect(window.location.search).not.toContain("posts.comment");
    });

    it("approves from the footer", async () => {
        await render(2);
        await act(async () => (document.querySelector("[data-testid=post-comment-approve]") as HTMLButtonElement).click());
        expect(calls.moderate).toEqual([{ id: 2, status: "approved" }]);
    });

    it("publishes the shop's reply only once there is text", async () => {
        await render(2);
        const send = document.querySelector("[data-testid=post-comment-reply-send]") as HTMLButtonElement;
        expect(reasonOf(send)).toBe(fa.Common.reasons.textRequired);
        const box = document.querySelector("textarea") as HTMLTextAreaElement;
        await act(async () => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
            setter.call(box, "  حدود دو روز با مصرف معمولی  ");
            box.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await act(async () => (document.querySelector("[data-testid=post-comment-reply-send]") as HTMLButtonElement).click());
        expect(calls.reply).toEqual([{ id: 2, body: "حدود دو روز با مصرف معمولی" }]);
    });
});
