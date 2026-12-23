import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fa from "../../messages/fa.json";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const login = vi.hoisted(() => ({ action: vi.fn() }));
vi.mock("#/lib/auth-actions", () => ({ loginWithOtpAction: login.action }));

const { PhoneLoginForm } = await import("./PhoneLoginForm");

let container: HTMLDivElement;
let root: Root;
const verified = () =>
    login.action.mock.calls.map(([, data]) => data as FormData).filter((data) => data.get("intent") === "verify");

beforeEach(async () => {
    login.action.mockReset();
    login.action.mockImplementation(async (_state: unknown, data: FormData) =>
        data.get("intent") === "request"
            ? { ok: false, step: "code", phone: "09121112233", error: null, sentAt: Date.now() }
            : { ok: false, step: "code", phone: "09121112233", error: "wrong", sentAt: Date.now() },
    );
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                <PhoneLoginForm locale="fa" next="/" />
            </NextIntlClientProvider>,
        ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>("button[value=request]")!.click());
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

async function typeCode(value: string) {
    const input = container.querySelector<HTMLInputElement>("input[name=code]")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

describe("the code step", () => {
    it("submits itself at the sixth digit, Persian digits too", async () => {
        await typeCode("۱۲۳۴۵");
        expect(verified()).toHaveLength(0);
        await typeCode("۱۲۳۴۵۶");
        expect(verified()).toHaveLength(1);
        expect(verified()[0]!.get("phone")).toBe("09121112233");
    });

    it("does not send a refused code again by itself, and sends the corrected one", async () => {
        await typeCode("111111");
        expect(container.textContent).toContain("wrong");
        await typeCode("111111");
        expect(verified()).toHaveLength(1);
        await typeCode("222222");
        expect(verified()).toHaveLength(2);
    });
});
