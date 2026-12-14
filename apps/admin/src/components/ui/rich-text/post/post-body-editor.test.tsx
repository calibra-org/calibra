import type { PostDocument } from "@raayti/composer/post";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestShop } from "#/test/shop-fixture";

import fa from "../../../../../messages/fa.json";

import { PostBodyEditor, type PostBodyEditorHandle } from "./post-body-editor";
import { paragraph } from "./test-editor";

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
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

async function mount(value: PostDocument, onFocusModeChange?: (on: boolean) => void) {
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
});
