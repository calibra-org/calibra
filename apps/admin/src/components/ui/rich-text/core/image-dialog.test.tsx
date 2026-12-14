import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fa from "../../../../../messages/fa.json";

import { type ImageDetails, ImageDetailsDialog, type ImageTextCaps } from "./image-dialog";

/** The image details dialog holds alt text and captions to the preset's caps, so a save is never refused over them. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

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

const INITIAL: ImageDetails = {
    src: "https://media.test/a.webp",
    alt: "آ".repeat(512),
    caption: "ز".repeat(400),
    size: "full",
    align: "center",
};

async function open(caps?: ImageTextCaps) {
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                <ImageDetailsDialog
                    open
                    mode="insert"
                    initial={INITIAL}
                    dir="rtl"
                    caps={caps}
                    onSubmit={() => undefined}
                    onClose={() => undefined}
                />
            </NextIntlClientProvider>,
        );
    });
    /** The dialog mounts in a portal once its open transition starts. */
    await vi.waitFor(
        () => {
            if (document.body.querySelector("input[aria-required]") === null) throw new Error("dialog not mounted");
        },
        { timeout: 3000, interval: 10 },
    );
    return {
        alt: document.body.querySelector<HTMLInputElement>("input[aria-required]")!,
        caption: document.body.querySelector<HTMLTextAreaElement>("textarea")!,
    };
}

describe("ImageDetailsDialog", () => {
    it("cuts a longer library alt text and caption to the caps and limits typing to them", async () => {
        const { alt, caption } = await open({ alt: 200, caption: 300 });
        expect(alt.value).toBe("آ".repeat(200));
        expect(alt.maxLength).toBe(200);
        expect(caption.value).toBe("ز".repeat(300));
        expect(caption.maxLength).toBe(300);
    });

    it("leaves the texts alone without caps (the product description)", async () => {
        const { alt, caption } = await open();
        expect(alt.value).toBe(INITIAL.alt);
        expect(caption.value).toBe(INITIAL.caption);
    });
});
