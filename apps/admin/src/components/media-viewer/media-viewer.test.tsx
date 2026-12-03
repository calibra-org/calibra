import { NextIntlClientProvider } from "next-intl";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../messages/en.json";
import fa from "../../../messages/fa.json";

import { MediaViewer, type ViewerItem } from "./media-viewer";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ITEMS: ViewerItem[] = [1, 2, 3, 4].map((id) => ({
    id,
    src: `https://cdn.test/${id}.webp`,
    preview: `https://cdn.test/${id}-large.webp`,
    thumb: `https://cdn.test/${id}-thumb.webp`,
    alt: `photo ${id}`,
    label: `photo-${id}.jpg`,
    width: 2000,
    height: 2000,
}));

let container: HTMLDivElement;
let root: Root;
let closed = 0;

class FakeResizeObserver {
    constructor(private readonly callback: () => void) {}
    observe() {
        this.callback();
    }
    disconnect() {}
    unobserve() {}
}

beforeEach(() => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
    Element.prototype.scrollIntoView = () => undefined;
    closed = 0;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function Harness({ start }: { start: number }) {
    const [active, setActive] = useState(start);
    return (
        <>
            <output data-testid="active">{active}</output>
            <MediaViewer open items={ITEMS} activeId={active} onActiveChange={setActive} onClose={() => (closed += 1)} />
        </>
    );
}

async function mount(locale: "fa" | "en", start = 2) {
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale={locale} messages={locale === "fa" ? fa : en}>
                <Harness start={start} />
            </NextIntlClientProvider>,
        );
    });
    /** The dialog defers its open by a frame so the enter animation plays. */
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
    });
}

const active = () => Number(container.querySelector("[data-testid=active]")?.textContent);
const stage = () => document.getElementById("media-viewer-stage") as HTMLElement;
const imageLayer = () => stage().querySelector<HTMLElement>(".will-change-transform");

async function press(key: string, target: EventTarget = stage()) {
    await act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
}

describe("MediaViewer keyboard", () => {
    it("steps with the arrows in Persian reading order: ← is next, → is previous", async () => {
        await mount("fa", 2);
        await press("ArrowLeft");
        expect(active()).toBe(3);
        await press("ArrowRight");
        await press("ArrowRight");
        expect(active()).toBe(1);
        /** No wrap-around at the first image. */
        await press("ArrowRight");
        expect(active()).toBe(1);
    });

    it("steps the other way in English, and Home / End jump to the ends", async () => {
        await mount("en", 2);
        await press("ArrowRight");
        expect(active()).toBe(3);
        await press("End");
        expect(active()).toBe(4);
        await press("Home");
        expect(active()).toBe(1);
    });

    it("zooms with + and −, pans with the arrows while zoomed, and 0 fits again", async () => {
        await mount("en", 2);
        await press("+");
        expect(imageLayer()?.style.transform).toContain("scale(1.5)");
        await press("ArrowLeft");
        /** Zoomed in, an arrow pans instead of stepping. */
        expect(active()).toBe(2);
        expect(imageLayer()?.style.transform).toMatch(/translate3d\((?!0px)/);
        await press("-");
        expect(imageLayer()?.style.transform).toContain("scale(1)");
        await press("+");
        await press("0");
        expect(imageLayer()?.style.transform).toMatch(/^translate3d\(0px, 0px, 0(px)?\) scale\(1\)$/);
    });

    it("leaves keys typed into a field alone", async () => {
        await mount("en", 2);
        const input = document.createElement("input");
        document.body.appendChild(input);
        await press("ArrowRight", input);
        expect(active()).toBe(2);
        input.remove();
    });

    it("opens a new image at fit", async () => {
        await mount("en", 2);
        await press("+");
        await press("+");
        const filmstrip = document.querySelectorAll<HTMLButtonElement>("nav button");
        await act(async () => filmstrip[3]?.click());
        expect(active()).toBe(4);
        expect(imageLayer()?.style.transform).toContain("scale(1)");
    });

    it("closes on Escape", async () => {
        await mount("en", 2);
        await press("Escape");
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
        expect(closed).toBe(1);
    });
});
