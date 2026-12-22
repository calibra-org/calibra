import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { NuqsAdapter } from "nuqs/adapters/react";
import { act, type Ref, useImperativeHandle } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProxyError } from "#/lib/queries/api-client";
import type { AdminPost } from "#/lib/queries/posts";
import { ShopInfoProvider } from "#/lib/shop/shop-info-context";
import { labelOf, reasonOf } from "#/test/button-reason";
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
    previewToken: vi.fn(),
    setFocusMode: vi.fn(),
    continueAtEnd: vi.fn(),
    publish: vi.fn(),
    focusModeChange: null as ((on: boolean) => void) | null,
    uploads: 0,
    bodyDoc: null as unknown,
    uploadsChange: null as ((count: number) => void) | null,
    references: [] as unknown[],
    members: [] as unknown[],
}));

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("./versions-sheet", () => ({ PostVersionsSheet: () => <p data-testid="versions-sheet-content">versions</p> }));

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
        onFocusModeChange,
        onUploadsChange,
    }: {
        value: unknown;
        editorRef: Ref<{
            getDocument: () => unknown;
            focus: () => void;
            setFocusMode: (on: boolean) => void;
            pendingUploads: () => number;
            continueAtEnd: () => void;
        }>;
        readOnly?: boolean;
        onFocusModeChange?: (on: boolean) => void;
        onUploadsChange?: (count: number) => void;
    }) => {
        state.focusModeChange = onFocusModeChange ?? null;
        state.uploadsChange = onUploadsChange ?? null;
        useImperativeHandle(
            editorRef,
            () => ({
                getDocument: () => state.bodyDoc ?? value,
                focus: () => {},
                setFocusMode: state.setFocusMode,
                pendingUploads: () => state.uploads,
                continueAtEnd: state.continueAtEnd,
            }),
            [value],
        );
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
vi.mock("#/lib/queries/team", () => ({ useTeamMembers: () => ({ data: state.members }) }));
vi.mock("#/lib/queries/product-picker", () => ({
    useProductPickerRows: (ids: number[]) =>
        ids.map((id) =>
            id === 404
                ? { id, status: "missing" }
                : {
                      id,
                      status: "ready",
                      row: { id, name: `محصول ${id}`, thumbnailUrl: null, price: null, deleted: false },
                  },
        ),
}));
vi.mock("#/lib/queries/post-taxonomy", () => {
    const source = (kind: string) => ({ kind, nodes: [], isPending: false, isError: false });
    return {
        usePostCategories: () => ({ data: [] }),
        usePostCategorySource: () => source("post_category"),
        usePostTagSource: () => source("post_tag"),
    };
});
vi.mock("#/lib/queries/posts", async (original) => {
    const idle = () => ({ mutateAsync: vi.fn(), isPending: false });
    return {
        ...(await original<typeof import("#/lib/queries/posts")>()),
        usePost: () => ({ data: state.post, isError: false, refetch: async () => ({ data: state.post }) }),
        usePostSlugCheck: () => ({ data: undefined, isFetching: false }),
        useSaveDraft: () => ({ mutateAsync: state.saveDraft, isPending: false }),
        useUpdatePost: () => ({ mutateAsync: state.update, isPending: false }),
        useDiscardDraft: idle,
        usePublishPost: () => ({ mutateAsync: state.publish, isPending: false }),
        useUnschedulePost: idle,
        usePostVisibility: idle,
        usePinPost: idle,
        usePostPreviewToken: () => ({ mutateAsync: state.previewToken, isPending: false }),
        useRestorePostVersion: idle,
        usePostReferences: (_id: number, enabled: boolean) => ({
            data: enabled ? state.references : undefined,
            isPending: !enabled,
            isError: false,
        }),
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
        comments_enabled: true,
        comments_count: 0,
        pinned: false,
        pin_position: null,
        author_user_id: null,
        author_name: null,
        primary_category_id: null,
        category_ids: [],
        tag_ids: [],
        cover_media_id: null,
        cover_url: null,
        reading_minutes: null,
        readiness: { passed: 6, total: 6, missing: [] },
        published_at: null,
        content_updated_at: null,
        scheduled_publish_at: null,
        draft_saved_at: "2026-12-14T08:00:00Z",
        updated_at: "2026-12-14T08:00:00Z",
        deleted_at: null,
        document: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "متن نوشته" }] }],
        } as unknown as AdminPost["document"],
        revision: 3,
        excerpt: { fa: "خلاصه", en: "English excerpt" },
        seo: { fa: { title: null, description: null }, en: { title: "EN SEO", description: "EN description" } },
        focus_keyword: { fa: null, en: null },
        cover_alt: { fa: null, en: null },
        og_image_id: null,
        og_image_url: null,
        author: { id: 1, name: "سارا" },
        old_slugs: [],
        related_posts: [],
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
    state.previewToken = vi.fn().mockResolvedValue({ url: "https://shop.test/blog/_preview/7?t=abc", expires_at: "x" });
    state.setFocusMode = vi.fn();
    state.continueAtEnd = vi.fn();
    state.uploads = 0;
    state.bodyDoc = null;
    state.references = [];
    state.members = [];
    state.publish = vi.fn().mockImplementation(async () => ({
        post: { ...state.post, ...LIVE, visible: true, has_unpublished_changes: false },
        version: null,
    }));
    window.history.replaceState(null, "", "/posts/7");
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const SHOP_INFO = { name: "ولتا", slug: "volta", storefrontUrl: "https://volta.shop.test" };

async function render(value = testShopValue()) {
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <QueryClientProvider client={new QueryClient()}>
                    <NuqsAdapter>
                        <TestShop value={value}>
                            <ShopInfoProvider shop={SHOP_INFO}>
                                <PostEditor id={7} />
                            </ShopInfoProvider>
                        </TestShop>
                    </NuqsAdapter>
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
}

/** Opens the publish dialog from the header and confirms «انتشار». */
async function publishNow() {
    await act(async () => byTestId<HTMLButtonElement>("post-publish")?.click());
    for (let tick = 0; tick < 20 && !document.querySelector("[data-testid=post-publish-confirm]"); tick += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
    }
    await act(async () => {
        document.querySelector<HTMLButtonElement>("[data-testid=post-publish-confirm]")?.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

/** Lets popovers and effects settle. */
async function settle() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

/** Opens a summary row's popover by its value's test id. */
async function openRow(id: string) {
    await act(async () => byTestId<HTMLButtonElement>(id)?.click());
    await settle();
}

/** Opens the header's ⋯ menu. */
async function openOverflow() {
    const trigger = container.querySelector<HTMLButtonElement>(`button[aria-label="${fa.RecordPage.moreActions}"]`)!;
    await act(async () => {
        trigger.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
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

function pressCanvasEnd() {
    act(() => {
        byTestId("post-canvas-end")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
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

    it("a press in the empty canvas under the text keeps writing", async () => {
        await render();
        pressCanvasEnd();
        expect(state.continueAtEnd).toHaveBeenCalledTimes(1);
    });

    it("a press under a trashed post's text does nothing", async () => {
        state.post = post({ display_status: "trashed", deleted_at: "2026-12-14T09:00:00Z" });
        await render();
        pressCanvasEnd();
        expect(state.continueAtEnd).not.toHaveBeenCalled();
    });

    it("shows staff no publish primary, and a live post's meta read-only except the focus keyword", async () => {
        state.post = post(LIVE);
        await render(staff());
        expect(byTestId("post-publish")).toBeNull();
        const blocked = byTestId<HTMLButtonElement>("post-publish-staff");
        expect(blocked && labelOf(blocked)).toBe(fa.PostEditor.primary.staffBlocked);
        expect(reasonOf(blocked)).toBe(fa.PostEditor.primary.staffBlockedHint);
        expect(byTestId("post-live-locked")).not.toBeNull();
        expect(container.querySelector<HTMLFieldSetElement>("fieldset:has([data-field=categoryIds])")?.disabled).toBe(true);
        await openRow("post-address");
        expect(document.querySelector<HTMLInputElement>("[data-testid=page-slug-input]")?.closest("fieldset")?.disabled).toBe(
            true,
        );
        expect(byTestId("post-visible-switch")?.hasAttribute("data-disabled")).toBe(true);
        expect(byTestId("post-pinned-switch")?.hasAttribute("data-disabled")).toBe(true);
        const seoTab = [...container.querySelectorAll<HTMLButtonElement>("[role=tab]")].find(
            (tab) => tab.textContent === fa.PostEditor.inspector.share,
        );
        await act(async () => seoTab?.click());
        expect(container.querySelector<HTMLFieldSetElement>("fieldset[data-field=seo-search]")?.disabled).toBe(true);
        expect(byTestId<HTMLInputElement>("post-focus-keyword")?.closest("fieldset")?.disabled).toBe(false);
        expect(byTestId<HTMLTextAreaElement>("post-title")?.readOnly).toBe(false);
    });

    it("lets staff edit a draft's meta", async () => {
        await render(staff());
        expect(byTestId("post-live-locked")).toBeNull();
        expect(byTestId("post-staff-note")).not.toBeNull();
        expect(container.querySelector<HTMLFieldSetElement>("fieldset:has([data-field=categoryIds])")?.disabled).toBe(false);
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

    it("shows the search preview, the social card and the SEO checklist on the SEO tab", async () => {
        state.post = post({
            document: {
                type: "doc",
                content: [{ type: "paragraph", content: [{ type: "text", text: "كتاب هاي خوب" }] }],
            } as unknown as AdminPost["document"],
        });
        await render();
        const seoTab = [...container.querySelectorAll<HTMLButtonElement>("[role=tab]")].find(
            (tab) => tab.textContent === fa.PostEditor.inspector.share,
        );
        await act(async () => seoTab?.click());
        expect(byTestId("post-serp")?.textContent).toContain("نوشتهٔ اول");
        expect(byTestId("post-serp")?.textContent).toContain("first-post");
        expect(byTestId("post-social-card")).not.toBeNull();
        const typography = container.querySelector("[data-check=typography]");
        expect(typography?.getAttribute("data-status")).toBe("warn");
        expect(byTestId("post-seo-fix-typography")).not.toBeNull();
    });

    it("lists the headings in the advanced group's outline", async () => {
        state.post = post({
            document: {
                type: "doc",
                content: [
                    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "بخش اول" }] },
                    { type: "heading", attrs: { level: 4 }, content: [{ type: "text", text: "زیربخش" }] },
                ],
            } as unknown as AdminPost["document"],
        });
        await render();
        await act(async () => byTestId<HTMLButtonElement>("post-advanced-trigger")?.click());
        const outline = byTestId("post-outline");
        expect(outline?.textContent).toContain("بخش اول");
        expect(outline?.querySelectorAll("button")).toHaveLength(2);
        expect(outline?.querySelector("[aria-label]")?.getAttribute("aria-label")).toBe(fa.PostEditor.outline.skipped);
    });

    it("opens the versions sheet through the URL", async () => {
        await render();
        await act(async () => byTestId<HTMLButtonElement>("post-versions")?.click());
        expect(new URLSearchParams(window.location.search).get("sheets")).toBe("posts.versions~all");
    });

    it("opens the preview in a tab reserved on the click, then points it at a fresh link", async () => {
        const tab = { opener: {} as unknown, location: { href: "about:blank" }, close: vi.fn() };
        const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
        await render();
        await act(async () => {
            byTestId<HTMLButtonElement>("post-preview")?.click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(open).toHaveBeenCalledWith("about:blank", "_blank");
        expect(tab.opener).toBeNull();
        expect(state.previewToken).toHaveBeenCalledTimes(1);
        expect(tab.location.href).toBe("https://shop.test/blog/_preview/7?t=abc");
        open.mockRestore();
    });

    it("closes the reserved tab and explains when previews are not set up", async () => {
        const tab = { opener: {}, location: { href: "about:blank" }, close: vi.fn() };
        const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
        state.previewToken = vi
            .fn()
            .mockRejectedValue(new ProxyError("unavailable", 409, { errors: [{ code: "E_POST_PREVIEW_UNAVAILABLE" }] }));
        await render();
        await act(async () => {
            byTestId<HTMLButtonElement>("post-preview")?.click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(tab.close).toHaveBeenCalled();
        expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: fa.PostEditor.preview.unavailable }));
        open.mockRestore();
    });

    it("turns focus mode on from the header and opens the shortcuts with ?", async () => {
        await render();
        await act(async () => byTestId<HTMLButtonElement>("post-focus-mode")?.click());
        expect(state.setFocusMode).toHaveBeenCalledWith(true);
        await act(async () => {
            document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "?", bubbles: true }));
        });
        expect(document.querySelector("[data-testid=post-shortcuts]")).not.toBeNull();
    });

    it("opens the shortcuts with the Persian layout's ؟ too, but not from a text field", async () => {
        await render();
        const field = document.createElement("input");
        document.body.append(field);
        await act(async () => {
            field.dispatchEvent(new KeyboardEvent("keydown", { key: "؟", bubbles: true }));
        });
        expect(document.querySelector("[data-testid=post-shortcuts]")).toBeNull();
        await act(async () => {
            document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "؟", bubbles: true }));
        });
        expect(document.querySelector("[data-testid=post-shortcuts]")).not.toBeNull();
        field.remove();
    });

    it("⌘⏎ opens the publish dialog from the title, but not when the body already took the key", async () => {
        await render();
        const dialogOpen = () => document.querySelector("[data-testid=post-publish-confirm]") !== null;
        const press = async (target: EventTarget, taken: boolean) => {
            const event = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
            if (taken) event.preventDefault();
            await act(async () => {
                target.dispatchEvent(event);
            });
            for (let tick = 0; tick < 20 && !dialogOpen(); tick += 1) {
                await act(async () => {
                    await new Promise((resolve) => setTimeout(resolve, 10));
                });
            }
        };
        await press(byTestId("post-body")!, true);
        expect(dialogOpen()).toBe(false);
        await press(byTestId("post-title")!, false);
        expect(dialogOpen()).toBe(true);
    });

    it("holds publish, preview and leaving while an image is still uploading", async () => {
        const open = vi.spyOn(window, "open").mockReturnValue(null);
        await render();
        state.uploads = 1;
        await act(async () => state.uploadsChange?.(1));
        await publishNow();
        expect(state.publish).not.toHaveBeenCalled();
        const pending = fa.PostEditor.uploadsPending.replace("{count, plural, other {# تصویر}}", "۱ تصویر");
        expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: pending }));
        await act(async () => byTestId<HTMLButtonElement>("post-preview")?.click());
        expect(open).not.toHaveBeenCalled();
        expect(state.previewToken).not.toHaveBeenCalled();

        const link = document.createElement("a");
        link.href = "/posts";
        document.body.append(link);
        await act(async () => link.click());
        expect(document.body.textContent).toContain(fa.RecordPage.leave.title);
        link.remove();
        open.mockRestore();
    });

    it("saves the draft and leaves without asking when the operator heads off mid-edit", async () => {
        await render();
        const title = byTestId<HTMLTextAreaElement>("post-title")!;
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
        await act(async () => {
            setter.call(title, "عنوان تازه");
            title.dispatchEvent(new Event("input", { bubbles: true }));
        });
        const link = document.createElement("a");
        link.href = "/posts";
        const followed = vi.fn((event: MouseEvent) => event.preventDefault());
        link.addEventListener("click", followed);
        document.body.append(link);
        await act(async () => link.click());
        for (let tick = 0; tick < 50 && followed.mock.calls.length === 0; tick += 1) {
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 10));
            });
        }
        expect(state.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ title: { fa: "عنوان تازه" } }));
        expect(document.body.textContent).not.toContain(fa.RecordPage.leave.title);
        expect(followed).toHaveBeenCalled();
        link.remove();
    });

    it("a navigation that unmounts the editor mid-edit still saves what the body holds", async () => {
        await render();
        state.bodyDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "تازه" }] }] };
        const title = byTestId<HTMLTextAreaElement>("post-title")!;
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
        await act(async () => {
            setter.call(title, "عنوان تازه");
            title.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await act(async () => root.render(<p>elsewhere</p>));
        expect(state.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ document: state.bodyDoc }));
    });

    it("offers «مشاهده در فروشگاه» on the publish toast once the post is live", async () => {
        const open = vi.spyOn(window, "open").mockReturnValue(null);
        await render();
        await publishNow();
        expect(state.publish).toHaveBeenCalledWith(expect.objectContaining({ base_revision: 3, publish_at: null }));
        const call = state.toast.mock.calls.find(([arg]) => arg.title === fa.PostEditor.publish.published)!;
        const action = call[0].data.action as { label: string; onAction: () => void };
        expect(action.label).toBe(fa.Posts.actions.viewOnStore);
        action.onAction();
        expect(open).toHaveBeenCalledWith(`https://volta.shop.test/blog/${state.post.slug}`, "_blank", "noopener");
        open.mockRestore();
    });

    it("a stale publish shows the conflict banner instead of a failure toast", async () => {
        state.publish = vi.fn().mockRejectedValue(
            new ProxyError("stale", 409, {
                errors: [{ code: "E_POST_STALE", message: "stale", revision: 9, updated_by: 2, updated_by_name: "سارا" }],
            }),
        );
        await render();
        expect(byTestId("post-overwrite")).toBeNull();
        await publishNow();
        expect(byTestId("post-overwrite")).not.toBeNull();
        expect(container.textContent).toContain(fa.PostEditor.conflict.byName.replace("{name}", "سارا"));
        expect(document.querySelector("[data-testid=post-publish-confirm]")).toBeNull();
        expect(state.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: fa.PostEditor.publish.failed }));
        expect(reasonOf(byTestId("post-publish"))).toBe(fa.PostEditor.primary.conflict);
    });

    it("the ⋯ menu links a live post to the shop and copies its address", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
        state.post = post({ ...LIVE, visible: true });
        await render();
        await openOverflow();
        const url = `https://volta.shop.test/blog/${state.post.slug}`;
        const view = document.querySelector<HTMLAnchorElement>(`[role=menu] a[href="${url}"]`);
        expect(view?.textContent).toContain(fa.Posts.actions.viewOnStore);
        expect(view?.getAttribute("target")).toBe("_blank");
        const copy = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
            (item) => item.textContent === fa.Posts.actions.copyLink,
        );
        await act(async () => {
            copy?.click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(writeText).toHaveBeenCalledWith(url);
    });

    it("the ⋯ menu has no shop links before the first publish", async () => {
        await render();
        await openOverflow();
        expect(document.querySelector("a[href^='https://volta.shop.test']")).toBeNull();
        expect(document.body.textContent).not.toContain(fa.Posts.actions.copyLink);
    });

    it("focus mode hides the inspector at every width; the header toggle only from xl", async () => {
        await render();
        const page = () => container.querySelector<HTMLElement>("[data-slot=record-page]")!;
        const hidesEverywhere = (className: string) => className.split(" ").includes("[&_[data-slot=record-aside]]:hidden");
        expect(page().className).not.toContain("record-aside]]:hidden");
        await act(async () => state.focusModeChange?.(true));
        expect(hidesEverywhere(page().className)).toBe(true);
        await act(async () => state.focusModeChange?.(false));
        expect(page().className).not.toContain("record-aside]]:hidden");
    });
    it("the publish row's button opens the publish dialog on the row's choice", async () => {
        state.post = post({ display_status: "scheduled", scheduled_publish_at: "2099-01-02T08:00:00Z" });
        await render();
        await openRow("post-publish-time");
        const zonePublish = document.querySelector<HTMLButtonElement>("[data-testid=post-zone-publish]");
        expect(zonePublish?.textContent).toBe(fa.PostEditor.zone.scheduleAction);
        await act(async () => zonePublish?.click());
        for (let tick = 0; tick < 20 && !document.querySelector("[data-testid=post-publish-confirm]"); tick += 1) await settle();
        const checked = document.querySelector("[role=dialog] [aria-checked=true], [role=dialog] [data-checked]");
        expect(checked?.textContent).toBe(fa.PostEditor.publish.later);
    });

    it("«همین حالا» on a scheduled post opens the dialog on now, and the primary publishes", async () => {
        state.post = post({ display_status: "scheduled", scheduled_publish_at: "2099-01-02T08:00:00Z" });
        await render();
        expect(byTestId("post-publish")?.textContent).toBe(fa.PostEditor.primary.editSchedule);
        await openRow("post-publish-time");
        const now = [...document.querySelectorAll<HTMLElement>("[role=radio]")].find(
            (radio) => radio.textContent === fa.PostEditor.publish.now,
        );
        await act(async () => now?.click());
        await settle();
        expect(byTestId("post-publish-time")?.textContent).toContain(fa.PostEditor.zone.now);
        expect(byTestId("post-publish")?.textContent).toBe(fa.PostEditor.primary.publish);
        const zonePublish = document.querySelector<HTMLButtonElement>("[data-testid=post-zone-publish]");
        expect(zonePublish?.textContent).toBe(fa.PostEditor.zone.publishAction);
        await act(async () => zonePublish?.click());
        for (let tick = 0; tick < 20 && !document.querySelector("[data-testid=post-publish-confirm]"); tick += 1) await settle();
        const checked = document.querySelector("[role=dialog] [aria-checked=true], [role=dialog] [data-checked]");
        expect(checked?.textContent).toBe(fa.PostEditor.publish.now);
    });

    it("a post with an empty body lists the blocker and cannot be confirmed", async () => {
        state.post = post({ document: { type: "doc", content: [{ type: "paragraph" }] } as unknown as AdminPost["document"] });
        await render();
        expect(byTestId("post-health-blocker-emptyBody")).not.toBeNull();
        await act(async () => byTestId<HTMLButtonElement>("post-publish")?.click());
        for (let tick = 0; tick < 20 && !document.querySelector("[data-testid=post-publish-confirm]"); tick += 1) await settle();
        expect(document.querySelector("[data-testid=post-publish-blockers]")?.textContent).toContain(
            fa.PostEditor.health.blockers.emptyBody,
        );
        const confirm = document.querySelector<HTMLButtonElement>("[data-testid=post-publish-confirm]");
        expect(reasonOf(confirm)).toBe(fa.PostEditor.publish.blocked);
        await act(async () => confirm?.click());
        expect(state.publish).not.toHaveBeenCalled();
    });

    it("saving a published post's first-publish date unchanged sends nothing", async () => {
        state.post = post({ ...LIVE, published_at: "2026-12-10T08:15:37Z" });
        await render();
        await openRow("post-publish-time");
        const save = document.querySelector<HTMLButtonElement>("[data-testid=post-published-at-save]");
        expect(reasonOf(save)).toBe(fa.Common.reasons.nothingChanged);
        await act(async () => save?.click());
        expect(state.update).not.toHaveBeenCalled();
    });

    it("unschedules a scheduled post from the publish row", async () => {
        state.post = post({ display_status: "scheduled", scheduled_publish_at: "2099-01-02T08:00:00Z" });
        await render();
        expect(byTestId("post-publish-time")?.textContent).toContain("۱۴۷۷");
        await openRow("post-publish-time");
        expect(document.querySelector("[data-testid=post-unschedule]")).not.toBeNull();
    });

    it("a readiness item opens and focuses the field that fixes it", async () => {
        await render();
        expect(byTestId("post-health")).not.toBeNull();
        await act(async () => byTestId<HTMLButtonElement>("post-health-noCategory")?.click());
        const field = container.querySelector("[data-field=categoryIds]");
        for (let tick = 0; tick < 30 && !field?.contains(document.activeElement); tick += 1) {
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 20));
            });
        }
        expect(field?.contains(document.activeElement)).toBe(true);
    });

    it("an admin picks another author from the team", async () => {
        state.members = [
            { id: 1, display_name: "سارا", email: "sara@shop.test", phone: null, avatar: null },
            { id: 2, display_name: null, email: "reza@shop.test", phone: null, avatar: null },
        ];
        await render();
        const trigger = byTestId<HTMLButtonElement>("post-author");
        expect(trigger?.textContent).toContain("سارا");
        expect(byTestId("post-author-name")).toBeNull();
    });

    it("staff see the author as text", async () => {
        await render(staff());
        expect(byTestId("post-author-name")?.textContent).toBe("سارا");
        expect(byTestId("post-author")).toBeNull();
    });

    it("lists the products the body shows, and says when one was deleted", async () => {
        state.post = post({
            document: {
                type: "doc",
                content: [
                    { type: "productCard", attrs: { product_id: 5 } },
                    { type: "productCard", attrs: { product_id: 404 } },
                ],
            } as unknown as AdminPost["document"],
        });
        await render();
        const group = byTestId("post-products")!;
        expect(group.querySelectorAll("[data-testid=post-product]")).toHaveLength(1);
        expect(group.querySelector("[data-testid=post-product-missing]")?.textContent).toBe(fa.PostEditor.products.deleted);
    });

    it("hides the products group while the body shows none", async () => {
        await render();
        expect(byTestId("post-products")).toBeNull();
    });

    it("counts the places that link here in the closed header, and lists them once opened", async () => {
        state.references = [
            {
                surface: "post_published",
                page_id: null,
                post_id: 9,
                page_key: null,
                section_id: null,
                label: { fa: "نوشتهٔ دیگر" },
            },
        ];
        await render();
        await settle();
        const trigger = byTestId<HTMLButtonElement>("post-linked-from-trigger")!;
        expect(trigger.textContent).toContain("۱");
        const group = byTestId("post-linked-from")!;
        await act(async () => trigger.click());
        await settle();
        expect(group.textContent).toContain("نوشتهٔ دیگر");
    });

    it("offers «مشاهده در فروشگاه» as the header action once a live post has nothing new", async () => {
        state.post = post({ ...LIVE, has_unpublished_changes: false });
        await render();
        expect(byTestId("post-publish")).toBeNull();
        expect(byTestId<HTMLAnchorElement>("post-view-on-store")?.getAttribute("href")).toBe(
            `https://volta.shop.test/blog/${state.post.slug}`,
        );
    });
});
