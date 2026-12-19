import type { PostDocument } from "@raayti/composer/post";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Editor } from "@tiptap/react";
import { NextIntlClientProvider } from "next-intl";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestShop } from "#/test/shop-fixture";

import fa from "../../../../../messages/fa.json";

import { PostBodyEditor, type PostBodyEditorHandle } from "./post-body-editor";
import { paragraph } from "./test-editor";

/** The media rows the editor resolves library pictures from: the ids it asks for, answered at once while `served`. */
const media = vi.hoisted(() => ({ served: false, asked: [] as number[][] }));
vi.mock("#/components/media-library/queries", async (original) => ({
    ...(await original<typeof import("#/components/media-library/queries")>()),
    useMediaMapByIds: (ids: readonly number[]) => {
        media.asked.push([...ids]);
        if (!media.served || ids.length === 0) return undefined;
        return new Map(ids.map((id) => [id, { id, url: `https://media.test/${id}.webp` }]));
    },
}));

/**
 * The post body editor mounted whole: focus mode (blog spec §5.3) collapses the sticky toolbar,
 * leaving the bubble menu and the slash menu, and a quote's source is typed under the quote.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    Element.prototype.scrollIntoView ??= () => undefined;
    /** jsdom lays nothing out; ProseMirror measures ranges when it scrolls the selection into view. */
    Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect ??= () => new DOMRect();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

async function mount(value: PostDocument, onFocusModeChange?: (on: boolean) => void, readOnly = false) {
    const handle = createRef<PostBodyEditorHandle>();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                <QueryClientProvider client={client}>
                    <TestShop>
                        <PostBodyEditor
                            value={value}
                            onDirty={() => undefined}
                            onFocusModeChange={onFocusModeChange}
                            readOnly={readOnly}
                            editorRef={handle}
                        />
                    </TestShop>
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
    for (let tick = 0; tick < 10; tick += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
        });
    }
    return handle;
}

function type(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

const toolbar = () => container.querySelector<HTMLElement>('[role="toolbar"][aria-orientation="horizontal"]');

describe("PostBodyEditor focus mode", () => {
    it("collapses the toolbar while focus mode is on", async () => {
        const onFocusModeChange = vi.fn();
        const handle = await mount({ type: "doc", content: [paragraph("متن")] } as PostDocument, onFocusModeChange);
        expect(toolbar()).not.toBeNull();
        expect(toolbar()!.classList.contains("hidden")).toBe(false);

        await act(async () => handle.current!.setFocusMode(true));
        expect(onFocusModeChange).toHaveBeenLastCalledWith(true);
        expect(toolbar()!.classList.contains("hidden")).toBe(true);

        await act(async () => handle.current!.setFocusMode(false));
        expect(onFocusModeChange).toHaveBeenLastCalledWith(false);
        expect(toolbar()!.classList.contains("hidden")).toBe(false);
    });

    it("keeps the editor's options through a re-render with the same props (no reset per keystroke)", async () => {
        const value = { type: "doc", content: [paragraph("متن")] } as PostDocument;
        await mount(value);
        const setOptions = vi.spyOn(Editor.prototype, "setOptions");
        await mount(value);
        expect(setOptions.mock.calls.filter(([options]) => options !== undefined && "extensions" in options)).toEqual([]);
        setOptions.mockRestore();
    });

    it("shows a library picture as soon as the post opens, before any edit", async () => {
        media.served = true;
        media.asked = [];
        try {
            const image = { type: "image", attrs: { media_id: 12, alt: "a", size: "full", align: "center" } };
            await mount({ type: "doc", content: [image, paragraph()] } as PostDocument);
            expect(media.asked.some((ids) => ids.includes(12))).toBe(true);
            expect(container.querySelector<HTMLImageElement>("figure img")?.getAttribute("src")).toBe(
                "https://media.test/12.webp",
            );
        } finally {
            media.served = false;
        }
    });

    it("shows a read-only post's missing-alt warning without a way to edit the image", async () => {
        const image = { type: "image", attrs: { media_id: 12, alt: "", size: "full", align: "center" } };
        const chip = () =>
            [...container.querySelectorAll("figure button, figure span")].find(
                (element) => element.textContent === fa.RichTextEditor.imageMissingAlt,
            );
        await mount({ type: "doc", content: [image, paragraph()] } as PostDocument, undefined, true);
        expect(chip()?.tagName).toBe("SPAN");
        act(() => root.unmount());
        root = createRoot(container);
        await mount({ type: "doc", content: [image, paragraph()] } as PostDocument);
        expect(chip()?.tagName).toBe("BUTTON");
    });

    it("edits a quote's source under the quote, and an emptied source is not stored", async () => {
        const handle = await mount({
            type: "doc",
            content: [{ type: "blockquote", attrs: { cite: "فردوسی" }, content: [paragraph("توانا بود")] }],
        } as PostDocument);
        const cite = () => container.querySelector<HTMLInputElement>("[data-testid=post-quote-cite]");
        expect(cite()?.value).toBe("فردوسی");
        expect(cite()?.getAttribute("aria-label")).toBe(fa.RichTextEditor.blocks.quote.cite);

        type(cite()!, "شاهنامه");
        expect(handle.current!.getDocument().content?.[0]).toMatchObject({ type: "blockquote", attrs: { cite: "شاهنامه" } });

        type(cite()!, "");
        expect(handle.current!.getDocument().content?.[0]).not.toHaveProperty("attrs");
    });

    it("pastes plain text through the post's paste rules (Arabic letters and digits fixed)", async () => {
        const readText = vi.fn().mockResolvedValue("قيمت 120 هزار");
        Object.defineProperty(navigator, "clipboard", { value: { readText }, configurable: true });
        const handle = await mount({ type: "doc", content: [paragraph()] } as PostDocument);
        const more = container.querySelector<HTMLButtonElement>(`button[aria-label="${fa.RichTextEditor.more}"]`)!;
        await act(async () => {
            more.click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        const item = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((row) =>
            row.textContent?.startsWith(fa.RichTextEditor.pastePlain),
        )!;
        await act(async () => {
            item.click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(readText).toHaveBeenCalled();
        expect(JSON.stringify(handle.current!.getDocument())).toContain("قیمت ۱۲۰ هزار");
    });

    it("shows a code block left to right in monospace, under its language's name", async () => {
        await mount({
            type: "doc",
            content: [
                { type: "codeBlock", attrs: { language: "typescript" }, content: [{ type: "text", text: "const a = 1;" }] },
            ],
        } as PostDocument);
        const pre = container.querySelector("pre")!;
        expect(pre.getAttribute("dir")).toBe("ltr");
        expect(pre.className).toContain("font-mono");
        const picker = container.querySelector(`[aria-label="${fa.RichTextEditor.blocks.codeBlock.language}"]`)!;
        expect(picker.textContent).toBe("TypeScript");
        expect(picker.closest("[dir]")?.getAttribute("dir")).toBe("ltr");
    });
});

describe("PostBodyEditor as the page's document", () => {
    async function mountInHosts(value: PostDocument) {
        const handle = createRef<PostBodyEditorHandle>();
        const bar = document.createElement("div");
        const meta = document.createElement("span");
        document.body.append(bar, meta);
        const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
        await act(async () => {
            root.render(
                <NextIntlClientProvider locale="fa" messages={fa}>
                    <QueryClientProvider client={client}>
                        <TestShop>
                            <PostBodyEditor
                                value={value}
                                onDirty={() => undefined}
                                editorRef={handle}
                                toolbarHost={bar}
                                footerHost={meta}
                            />
                        </TestShop>
                    </QueryClientProvider>
                </NextIntlClientProvider>,
            );
        });
        for (let tick = 0; tick < 10; tick += 1) {
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 5));
            });
        }
        return { handle, bar, meta };
    }

    it("puts the toolbar in the page's bar and the counts in its meta line, with no box or footer around the text", async () => {
        const { bar, meta } = await mountInHosts({ type: "doc", content: [paragraph("یک دو سه")] } as PostDocument);
        expect(bar.querySelector('[role="toolbar"][aria-orientation="horizontal"]')).not.toBeNull();
        expect(toolbar()).toBeNull();
        expect(meta.textContent).toContain("۳ واژه");
        expect(meta.textContent).toContain(fa.RichTextEditor.readingTime.replace("{minutes}", "۱"));
        const frame = container.querySelector<HTMLElement>("[data-slot=rich-text-editor]")!;
        expect(frame.dataset.variant).toBe("document");
        expect(frame.className).not.toContain("border");
        expect(container.textContent).not.toContain(fa.RichTextEditor.dropHint);
        bar.remove();
        meta.remove();
    });

    it("an empty post's meta line counts its words but claims no reading time", async () => {
        const { bar, meta } = await mountInHosts({ type: "doc", content: [{ type: "paragraph" }] } as PostDocument);
        expect(meta.textContent).toContain("۰ واژه");
        expect(meta.textContent).not.toContain(fa.RichTextEditor.readingTime.replace("{minutes}", "۱"));
        bar.remove();
        meta.remove();
    });

    it("renders a callout as a real aside, with no stray `as` attribute leaking into the markup", async () => {
        const callout = { type: "callout", attrs: { tone: "tip", title: "" }, content: [paragraph("نکته")] };
        const { bar, meta } = await mountInHosts({ type: "doc", content: [callout] } as PostDocument);
        const block = container.querySelector("[data-post-block]")!;
        expect(block.tagName).toBe("ASIDE");
        expect(block.hasAttribute("as")).toBe(false);
        bar.remove();
        meta.remove();
    });

    it("a press under the text keeps writing in a new paragraph after a block, or in the empty last line", async () => {
        const card = { type: "productCard", attrs: { product_id: 5, layout: "horizontal", note: "" } };
        const { handle, bar, meta } = await mountInHosts({ type: "doc", content: [paragraph("متن"), card] } as PostDocument);
        await act(async () => handle.current!.continueAtEnd());
        await act(async () => handle.current!.continueAtEnd());
        const blocks = container.querySelectorAll(".ProseMirror > *");
        expect([...blocks].map((block) => block.tagName)).toEqual(["P", "DIV", "P"]);
        bar.remove();
        meta.remove();
    });
});
