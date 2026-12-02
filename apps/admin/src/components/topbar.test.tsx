import { createTranslator } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../messages/en.json";
import fa from "../../messages/fa.json";

import { NotificationDot } from "./NotificationBell";
import { accountInitials } from "./UserAvatar";

/**
 * The top bar's pieces that carry rules: the bell's unread dot (decorative, no number, so the
 * button's label carries the real count) and the avatar initials.
 */
vi.mock("#/views/orders/list/order-preview-sheet-definition", () => ({ orderPreviewSheet: { useSheet: () => ({}) } }));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: () => null,
    getPathname: () => "/",
    usePathname: () => "/",
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("#/lib/auth-actions", () => ({ logoutAction: vi.fn() }));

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

describe("NotificationDot", () => {
    it("renders nothing when nothing is unread", () => {
        act(() => root.render(<NotificationDot count={0} />));
        expect(container.querySelector("[data-testid=notification-badge]")).toBeNull();
    });

    it("is a decorative dot with no number, however many are unread", () => {
        act(() => root.render(<NotificationDot count={40} />));
        const dot = container.querySelector("[data-testid=notification-badge]")!;
        expect(dot.textContent).toBe("");
        expect(dot.getAttribute("aria-hidden")).toBe("true");
    });
});

describe("bell label", () => {
    it.each([
        ["en", en, "Notifications, 40 unread"],
        ["fa", fa, "اعلان‌ها، ۴۰ خوانده‌نشده"],
    ] as const)("states the exact count in %s digits, beyond the badge cap", (locale, messages, expected) => {
        const t = createTranslator({ locale, messages, namespace: "Notifications" });
        expect(t("labelWithCount", { count: 40 })).toBe(expected);
    });
});

describe("accountInitials", () => {
    it.each([
        ["Sara Ahmadi", "sara@volta.ir", "SA"],
        ["سارا احمدی", "sara@volta.ir", "سا"],
        ["Sara", "sara@volta.ir", "S"],
        ["admin@electro.raayti.dev", "admin@electro.raayti.dev", "A"],
        ["", "mohammad.ali@volta.ir", "M"],
    ])("%s / %s → %s", (name, email, expected) => {
        expect(accountInitials(name, email)).toBe(expected);
    });

    it("keeps one letter in table rows", () => {
        expect(accountInitials("سارا احمدی", "", { max: 1 })).toBe("س");
        expect(accountInitials("", "", { max: 1 })).toBe("?");
    });
});
