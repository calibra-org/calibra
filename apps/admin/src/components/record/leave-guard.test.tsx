import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fa from "../../../messages/fa.json";

import { GUARD_STATE_KEY, interceptableAnchor, LeaveGuard } from "./leave-guard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const onNavigate = vi.fn();

function Harness({ when, settle }: { when: boolean; settle?: () => Promise<boolean> }) {
    return (
        <NextIntlClientProvider locale="fa" messages={fa}>
            <LeaveGuard when={when} settle={settle}>
                {/* oxlint-disable-next-line nextjs/no-html-link-for-pages -- the guard listens for raw anchor clicks; a plain <a> is exactly what it must catch */}
                <a
                    href="/coupons"
                    data-testid="internal"
                    onClick={(event) => {
                        event.preventDefault();
                        onNavigate("/coupons");
                    }}
                >
                    list
                </a>
                <a
                    href="https://example.com/docs"
                    data-testid="external"
                    onClick={(event) => {
                        event.preventDefault();
                        onNavigate("external");
                    }}
                >
                    docs
                </a>
                <a
                    href="/coupons"
                    target="_blank"
                    data-testid="blank"
                    onClick={(event) => {
                        event.preventDefault();
                        onNavigate("blank");
                    }}
                >
                    new tab
                </a>
            </LeaveGuard>
        </NextIntlClientProvider>
    );
}

function render(when: boolean, settle?: () => Promise<boolean>) {
    act(() => root.render(<Harness when={when} settle={settle} />));
}

function click(testId: string, init: MouseEventInit = {}) {
    const anchor = container.querySelector<HTMLAnchorElement>(`[data-testid="${testId}"]`)!;
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
    act(() => {
        anchor.dispatchEvent(event);
    });
    return event;
}

const dialog = () => document.querySelector('[role="alertdialog"]');

async function flush(ms = 0) {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
    });
}

beforeEach(() => {
    window.history.replaceState(null, "", "/coupons/7");
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    onNavigate.mockReset();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("interceptableAnchor", () => {
    function anchorEvent(href: string, init: MouseEventInit = {}, attrs: Record<string, string> = {}) {
        const anchor = document.createElement("a");
        anchor.href = href;
        for (const [key, value] of Object.entries(attrs)) anchor.setAttribute(key, value);
        document.body.append(anchor);
        const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
        Object.defineProperty(event, "target", { value: anchor });
        anchor.remove();
        return event;
    }

    it("takes same-origin links to another page", () => {
        expect(interceptableAnchor(anchorEvent("/orders"))).not.toBeNull();
    });

    it("lets external, new-tab, download, modified and same-page links through", () => {
        expect(interceptableAnchor(anchorEvent("https://example.com/"))).toBeNull();
        expect(interceptableAnchor(anchorEvent("/orders", {}, { target: "_blank" }))).toBeNull();
        expect(interceptableAnchor(anchorEvent("/orders", {}, { download: "" }))).toBeNull();
        expect(interceptableAnchor(anchorEvent("/orders", { metaKey: true }))).toBeNull();
        expect(interceptableAnchor(anchorEvent("/orders", { button: 1 }))).toBeNull();
        expect(interceptableAnchor(anchorEvent("/coupons/7#usage"))).toBeNull();
        expect(interceptableAnchor(anchorEvent("?sheets=taxonomy.detail~tag:4", {}, { "data-sheet-link": "" }))).toBeNull();
    });
});

describe("LeaveGuard", () => {
    it("does nothing while the form is clean", () => {
        render(false);
        click("internal");
        expect(onNavigate).toHaveBeenCalledWith("/coupons");
        expect(dialog()).toBeNull();
        const unload = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(unload);
        expect(unload.defaultPrevented).toBe(false);
    });

    it("stops an in-app link while dirty and asks, and staying keeps the page", async () => {
        render(true);
        const event = click("internal");
        expect(event.defaultPrevented).toBe(true);
        expect(onNavigate).not.toHaveBeenCalled();
        await flush();
        expect(dialog()?.textContent).toContain("تغییرات ذخیره نشده‌اند");

        const stay = [...document.querySelectorAll("button")].find((button) => button.textContent === "ماندن")!;
        act(() => stay.click());
        await flush();
        expect(onNavigate).not.toHaveBeenCalled();
    });

    it("follows the link after «رها کردن تغییرات»", async () => {
        render(true);
        click("internal");
        await flush();
        const leave = [...document.querySelectorAll("button")].find((button) => button.textContent === "رها کردن تغییرات")!;
        act(() => leave.click());
        await flush(500);
        expect(onNavigate).toHaveBeenCalledWith("/coupons");
    });

    it("follows the link without asking once the page settles its unsaved work", async () => {
        const settle = vi.fn().mockResolvedValue(true);
        render(true, settle);
        const event = click("internal");
        expect(event.defaultPrevented).toBe(true);
        await flush(500);
        expect(settle).toHaveBeenCalledTimes(1);
        expect(dialog()).toBeNull();
        expect(onNavigate).toHaveBeenCalledWith("/coupons");
    });

    it("asks when settling fails", async () => {
        render(true, () => Promise.reject(new Error("offline")));
        click("internal");
        await flush();
        expect(dialog()?.textContent).toContain("تغییرات ذخیره نشده‌اند");
        expect(onNavigate).not.toHaveBeenCalled();
    });

    it("lets external and new-tab links through to their own handlers", () => {
        render(true);
        click("external");
        click("blank");
        expect(onNavigate.mock.calls).toEqual([["external"], ["blank"]]);
        expect(dialog()).toBeNull();
    });

    it("blocks tab close and reload only while dirty", () => {
        render(true);
        const unload = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(unload);
        expect(unload.defaultPrevented).toBe(true);
    });

    it("pushes one history sentinel while dirty and pops it once clean", async () => {
        const before = window.history.length;
        render(true);
        expect((window.history.state as Record<string, unknown>)[GUARD_STATE_KEY]).toBeTypeOf("string");
        expect(window.history.length).toBe(before + 1);
        render(false);
        await flush(50);
        expect((window.history.state as Record<string, unknown> | null)?.[GUARD_STATE_KEY]).toBeUndefined();
    });

    it("asks when the browser's Back leaves the sentinel, and re-arms it", async () => {
        render(true);
        await act(async () => {
            window.history.back();
            await new Promise((resolve) => setTimeout(resolve, 50));
        });
        expect(dialog()?.textContent).toContain("تغییرات ذخیره نشده‌اند");
        expect((window.history.state as Record<string, unknown>)[GUARD_STATE_KEY]).toBeTypeOf("string");
    });
});
