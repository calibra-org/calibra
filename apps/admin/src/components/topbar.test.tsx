import { createTranslator } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../messages/en.json";
import fa from "../../messages/fa.json";

import { accountInitials } from "./AccountMenu";
import { NotificationCountBadge } from "./NotificationBell";

/**
 * The top bar's pieces that carry rules: the bell badge (one digit or `9+`, localized digits,
 * decorative so the button's label carries the real count) and the avatar initials.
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

describe("NotificationCountBadge", () => {
    it("renders nothing when nothing is unread", () => {
        act(() => root.render(<NotificationCountBadge count={0} locale="fa" />));
        expect(container.querySelector("[data-testid=notification-badge]")).toBeNull();
    });

    it("caps at 9+ in Persian digits and stays hidden from assistive tech", () => {
        act(() => root.render(<NotificationCountBadge count={40} locale="fa" />));
        const badge = container.querySelector("[data-testid=notification-badge]")!;
        expect(badge.textContent).toBe("۹+");
        expect(badge.getAttribute("aria-hidden")).toBe("true");
    });

    it("spells out a single digit", () => {
        act(() => root.render(<NotificationCountBadge count={4} locale="en" />));
        expect(container.querySelector("[data-testid=notification-badge]")!.textContent).toBe("4");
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
        ["admin@electro.calibra.dev", "admin@electro.calibra.dev", "A"],
        ["", "mohammad.ali@volta.ir", "M"],
    ])("%s / %s → %s", (name, email, expected) => {
        expect(accountInitials(name, email)).toBe(expected);
    });
});
