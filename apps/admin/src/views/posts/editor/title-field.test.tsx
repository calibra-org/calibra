import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import fa from "../../../../messages/fa.json";

import { TitleField } from "./title-field";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function show(value: string) {
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                <TitleField
                    value={value}
                    onChange={() => undefined}
                    onEnter={() => undefined}
                    placeholderTitle={fa.PostEditor.untitled}
                />
            </NextIntlClientProvider>,
        ),
    );
    return container.querySelector<HTMLTextAreaElement>("[data-testid=post-title]")!;
}

/** A fresh post's stand-in title is a placeholder, not a heading the operator wrote. */
describe("TitleField", () => {
    it("draws a new post's stand-in title in the placeholder colour", () => {
        expect(show(fa.PostEditor.untitled).className).toContain("text-faint");
    });

    it("draws a written title in the heading colour", () => {
        const field = show("راهنمای خرید گوشی");
        expect(field.className).toContain("text-foreground-heading");
        expect(field.className.split(" ")).not.toContain("text-faint");
    });
});
