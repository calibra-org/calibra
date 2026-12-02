import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { StatusBadge } from "./StatusBadge";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});

afterEach(() => {
    act(() => root.unmount());
    host.remove();
});

describe("StatusBadge", () => {
    it("carries the tone's dot by default (the table's status column)", () => {
        act(() => root.render(<StatusBadge tone="success">پرداخت‌شده</StatusBadge>));
        expect(host.querySelector(".bg-success-dot")).not.toBeNull();
        expect(host.textContent).toBe("پرداخت‌شده");
    });

    it("drops the dot for an attention pill and keeps the tint", () => {
        act(() =>
            root.render(
                <StatusBadge tone="warning" dot={false} title="۱۴۰۵/۰۹/۱۲ ۱۴:۱۶">
                    در انتظار پرداخت
                </StatusBadge>,
            ),
        );
        const pill = host.firstElementChild as HTMLElement;
        expect(pill.querySelector(".bg-warning-dot")).toBeNull();
        expect(pill.className).toContain("bg-warning-subtle");
        expect(pill.title).toBe("۱۴۰۵/۰۹/۱۲ ۱۴:۱۶");
    });
});
