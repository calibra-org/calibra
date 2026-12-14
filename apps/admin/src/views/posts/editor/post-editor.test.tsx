import { NextIntlClientProvider } from "next-intl";
import { act, type Ref, useImperativeHandle } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminPost } from "#/lib/queries/posts";
import { TestShop, testCapabilities, testShopValue } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

/**
 * The post editor screen (blog spec §5.3) with the tiptap canvas mocked: who sees the publish
 * primary, staff's read-only live meta, and that saving in the editing language leaves the other
 * language's text alone.
 */

const state = vi.hoisted(() => ({
    post: null as unknown as AdminPost,
    saveDraft: vi.fn(),
    update: vi.fn(),
    toast: vi.fn(),
}));

vi.mock("idb-keyval", () => ({
    get: async () => undefined,
    set: async () => undefined,
    del: async () => undefined,
}));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
    usePathname: () => "/posts/7",
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("#/components/ui/toast", () => ({ toast: { add: state.toast } }));
vi.mock("#/components/ui/lazy-post-editor", () => ({
    LazyPostBodyEditor: ({
        value,
        editorRef,
        readOnly,
    }: {
        value: unknown;
        editorRef: Ref<{ getDocument: () => unknown; focus: () => void }>;
        readOnly?: boolean;
    }) => {
        useImperativeHandle(editorRef, () => ({ getDocument: () => value, focus: () => {} }), [value]);
        return <div data-testid="post-body" data-readonly={readOnly ? "true" : "false"} />;
    },
}));
vi.mock("#/views/posts/shared/use-post-actions", () => ({
    usePostActions: () => ({
        duplicatePost: vi.fn(),
        trashPost: vi.fn(),
        restorePost: vi.fn(),
        deletePost: vi.fn(),
    }),
}));
vi.mock("#/lib/queries/team", () => ({ useTeamMembers: () => ({ data: [] }) }));
vi.mock("#/lib/queries/post-taxonomy", () => ({ usePostCategories: () => ({ data: [] }) }));
vi.mock("#/lib/queries/posts", async (original) => {
    const idle = () => ({ mutateAsync: vi.fn(), isPending: false });
    return {
        ...(await original<typeof import("#/lib/queries/posts")>()),
        usePost: () => ({ data: state.post, isError: false, refetch: async () => ({ data: state.post }) }),
        usePostSlugCheck: () => ({ data: undefined, isFetching: false }),
        useSaveDraft: () => ({ mutateAsync: state.saveDraft, isPending: false }),
        useUpdatePost: () => ({ mutateAsync: state.update, isPending: false }),
        useDiscardDraft: idle,
        usePublishPost: idle,
        useUnschedulePost: idle,
        usePostVisibility: idle,
        usePinPost: idle,
    };
});

const { PostEditor } = await import("./post-editor");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

function post(overrides: Partial<AdminPost> = {}): AdminPost {
    return {
        id: 7,
        slug: "first-post",
        url_path: "/blog/first-post",
        title: { fa: "نوشتهٔ اول", en: "First post" },
        visible: true,
        display_status: "draft",
        has_unpublished_changes: true,
        noindex: false,
        pinned: false,
        pin_position: null,
        author_user_id: null,
        primary_category_id: null,
        category_ids: [],
        tag_ids: [],
        cover_media_id: null,
        cover_url: null,
        reading_minutes: null,
        published_at: null,
        content_updated_at: null,
        scheduled_publish_at: null,
        draft_saved_at: "2026-12-14T08:00:00Z",
        updated_at: "2026-12-14T08:00:00Z",
        deleted_at: null,
        document: { type: "doc", content: [{ type: "paragraph" }] } as unknown as AdminPost["document"],
        revision: 3,
        excerpt: { fa: "خلاصه", en: "English excerpt" },
        seo: { fa: { title: null, description: null }, en: { title: "EN SEO", description: "EN description" } },
        focus_keyword: { fa: null, en: null },
        cover_alt: { fa: null, en: null },
        og_image_id: null,
        og_image_url: null,
        author: { id: 1, name: "سارا" },
        old_slugs: [],
        live: null,
        limits: { max_posts: 500, used: 3 },
        ...overrides,
    };
}

const LIVE: Partial<AdminPost> = {
    display_status: "published",
    published_at: "2026-12-10T08:00:00Z",
    live: {
        version_id: 1,
        number: 2,
        title: { fa: "نوشتهٔ اول" },
        published_at: "2026-12-10T08:00:00Z",
        reading_minutes: 3,
        word_count: 600,
    },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    state.post = post();
    state.saveDraft = vi.fn().mockImplementation(async () => ({ ...state.post, revision: 4 }));
    state.update = vi.fn().mockImplementation(async () => state.post);
    state.toast.mockClear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

async function render(value = testShopValue()) {
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <TestShop value={value}>
                    <PostEditor id={7} />
                </TestShop>
            </NextIntlClientProvider>,
        );
    });
}

const byTestId = <T extends HTMLElement = HTMLElement>(id: string) => container.querySelector<T>(`[data-testid=${id}]`);

function type(element: HTMLTextAreaElement | HTMLInputElement, value: string) {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
    act(() => {
        setter.call(element, value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

const staff = () => testShopValue({ role: "staff", capabilities: testCapabilities(["posts.publish", "team.manage"], "admin") });

describe("PostEditor", () => {
    it("gives an admin the publish primary and the title on the canvas", async () => {
        await render();
        expect(byTestId("post-publish")?.textContent).toBe(fa.PostEditor.primary.publish);
        expect(byTestId("post-publish-staff")).toBeNull();
        expect(byTestId<HTMLTextAreaElement>("post-title")?.value).toBe("نوشتهٔ اول");
        expect(byTestId("post-body")?.dataset.readonly).toBe("false");
    });

    it("shows staff no publish primary, and a live post's meta read-only except the focus keyword", async () => {
        state.post = post(LIVE);
        await render(staff());
        expect(byTestId("post-publish")).toBeNull();
        const blocked = byTestId<HTMLButtonElement>("post-publish-staff");
        expect(blocked?.textContent).toBe(fa.PostEditor.primary.staffBlocked);
        expect(blocked?.disabled).toBe(true);
        expect(byTestId("post-live-locked")).not.toBeNull();
        expect(container.querySelector<HTMLFieldSetElement>("fieldset[data-field=slug]")?.disabled).toBe(true);
        expect(byTestId("post-visible-switch")?.hasAttribute("data-disabled")).toBe(true);
        expect(byTestId("post-pinned-switch")?.hasAttribute("data-disabled")).toBe(true);
        const seoTab = [...container.querySelectorAll<HTMLButtonElement>("[role=tab]")].find(
            (tab) => tab.textContent === fa.PostEditor.inspector.seo,
        );
        await act(async () => seoTab?.click());
        expect(container.querySelector<HTMLFieldSetElement>("fieldset[data-field=seo-search]")?.disabled).toBe(true);
        expect(byTestId<HTMLInputElement>("post-focus-keyword")?.closest("fieldset")?.disabled).toBe(false);
        expect(byTestId<HTMLTextAreaElement>("post-title")?.readOnly).toBe(false);
    });

    it("lets staff edit a draft's meta", async () => {
        await render(staff());
        expect(byTestId("post-live-locked")).toBeNull();
        expect(container.querySelector<HTMLFieldSetElement>("fieldset[data-field=slug]")?.disabled).toBe(false);
        expect(byTestId("post-visible-switch")?.hasAttribute("data-disabled")).toBe(true);
    });

    it("saves only the editing language: the English title and excerpt stay as stored", async () => {
        await render();
        type(byTestId<HTMLTextAreaElement>("post-title")!, "عنوان تازه");
        await act(async () => {
            window.dispatchEvent(new Event("blur"));
            await Promise.resolve();
        });
        expect(state.saveDraft).toHaveBeenCalledTimes(1);
        const draft = state.saveDraft.mock.calls[0]![0] as { title: Record<string, string>; base_revision: number };
        expect(draft.base_revision).toBe(3);
        expect(draft.title).toEqual({ fa: "عنوان تازه" });

        const excerpt = container.querySelector<HTMLTextAreaElement>("textarea[name='excerpt.fa']")!;
        type(excerpt, "خلاصهٔ تازه");
        const save = byTestId<HTMLButtonElement>("post-save-meta")!;
        await act(async () => {
            save.click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(state.update).toHaveBeenCalledTimes(1);
        const body = state.update.mock.calls[0]![0] as { excerpt?: Record<string, string | null>; seo?: unknown };
        expect(body.excerpt?.fa).toBe("خلاصهٔ تازه");
        expect(body.excerpt).toEqual({ fa: "خلاصهٔ تازه" });
        expect(body.seo).toBeUndefined();
    });

    it("locks a trashed post's canvas", async () => {
        state.post = post({ display_status: "trashed", deleted_at: "2026-12-14T09:00:00Z" });
        await render();
        expect(byTestId("post-body")?.dataset.readonly).toBe("true");
        expect(byTestId<HTMLTextAreaElement>("post-title")?.readOnly).toBe(true);
        expect(byTestId("post-publish")).toBeNull();
        expect(byTestId("post-restore")).not.toBeNull();
    });
});
