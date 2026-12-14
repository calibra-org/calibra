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
 * Focus mode in the post body (blog spec §5.3): the sticky toolbar collapses, leaving the bubble
 * menu and the slash menu, and comes back when focus mode ends.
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

const toolbar = () => container.querySelector<HTMLElement>('[role="toolbar"][aria-orientation="horizontal"]');

describe("PostBodyEditor focus mode", () => {
    it("collapses the toolbar while focus mode is on", async () => {
        const handle = createRef<PostBodyEditorHandle>();
        const onFocusModeChange = vi.fn();
        const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
        await act(async () => {
            root.render(
                <NextIntlClientProvider locale="fa" messages={fa}>
                    <QueryClientProvider client={client}>
                        <TestShop>
                            <PostBodyEditor
                                value={{ type: "doc", content: [paragraph("متن")] } as PostDocument}
                                onDirty={() => undefined}
                                onFocusModeChange={onFocusModeChange}
                                editorRef={handle}
                            />
                        </TestShop>
                    </QueryClientProvider>
                </NextIntlClientProvider>,
            );
        });
        expect(toolbar()).not.toBeNull();
        expect(toolbar()!.classList.contains("hidden")).toBe(false);

        await act(async () => handle.current!.setFocusMode(true));
        expect(onFocusModeChange).toHaveBeenLastCalledWith(true);
        expect(toolbar()!.classList.contains("hidden")).toBe(true);

        await act(async () => handle.current!.setFocusMode(false));
        expect(onFocusModeChange).toHaveBeenLastCalledWith(false);
        expect(toolbar()!.classList.contains("hidden")).toBe(false);
    });
});
