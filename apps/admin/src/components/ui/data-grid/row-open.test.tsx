import { act, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataTableCard } from "./row-open";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const onOpen = vi.fn();

beforeEach(() => {
    onOpen.mockReset();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const render = (children: ReactNode, open: (() => void) | undefined = onOpen) =>
    act(() => root.render(<DataTableCard onOpen={open}>{children}</DataTableCard>));
const click = (id: string) => act(() => (document.getElementById(id) as HTMLElement).click());

describe("DataTableCard", () => {
    it("opens from plain content", () => {
        render(<p id="text">x</p>);
        click("text");
        expect(onOpen).toHaveBeenCalledTimes(1);
    });

    it("leaves its controls, and anything portalled out of it, alone", () => {
        render(
            <>
                <button id="button" type="button">
                    x
                </button>
                <a id="link" href="#x">
                    x
                </a>
                {createPortal(<p id="portal">x</p>, document.body)}
            </>,
        );
        for (const id of ["button", "link", "portal"]) click(id);
        expect(onOpen).not.toHaveBeenCalled();
    });

    it("opens from a chip list, which is a button for the keyboard only", () => {
        render(
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- mirrors the real chip list, a span with a button role
            <span id="chips" role="button" tabIndex={0} data-slot="chip-list">
                x
            </span>,
        );
        click("chips");
        expect(onOpen).toHaveBeenCalledTimes(1);
    });

    it("opens with Enter on the card itself", () => {
        render(
            <button id="button" type="button">
                x
            </button>,
        );
        const press = (element: Element) =>
            act(() => void element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
        press(document.getElementById("button") as Element);
        expect(onOpen).not.toHaveBeenCalled();
        press(container.querySelector("[data-slot=data-table-card]") as Element);
        expect(onOpen).toHaveBeenCalledTimes(1);
    });
});
