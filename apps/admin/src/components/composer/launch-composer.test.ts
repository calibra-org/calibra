import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setActiveShop } from "#/lib/queries/api-client";

import { launchComposer, pageTarget, reserveComposerTab } from "./launch-composer";

/**
 * "Edit in Composer" from a menu and "Create and design": the same CSRF-carrying form POST as
 * `CustomizeShopForm`, built on the fly; the reserved tab is cut from the admin before it loads.
 */
describe("launchComposer", () => {
    let submitted: HTMLFormElement[];

    beforeEach(() => {
        submitted = [];
        setActiveShop("aurora");
        document.cookie = "admin_csrf=csrf-xyz; path=/";
        vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(function (this: HTMLFormElement) {
            submitted.push(this);
        });
    });

    afterEach(() => {
        setActiveShop(null);
        vi.restoreAllMocks();
    });

    it("posts the page target, locale and CSRF value to the launch route, then removes the form", () => {
        launchComposer(pageTarget(42), "en", "tab-1");
        expect(submitted).toHaveLength(1);
        const form = submitted[0]!;
        expect(form.method).toBe("post");
        expect(form.getAttribute("action")).toBe("/api/composer/aurora/launch");
        expect(form.target).toBe("tab-1");
        const field = (name: string) => form.querySelector<HTMLInputElement>(`input[name=${name}]`)!.value;
        expect(field("page")).toBe("page:42");
        expect(field("locale")).toBe("en");
        expect(field("csrf")).toBe("csrf-xyz");
        expect(form.isConnected).toBe(false);
    });

    it("opens a new tab by default", () => {
        launchComposer("home", "fa");
        expect(submitted[0]!.target).toBe("_blank");
    });
});

describe("reserveComposerTab", () => {
    afterEach(() => vi.restoreAllMocks());

    it("opens a named blank tab and cuts its opener", () => {
        const tab = { opener: window as unknown, close: vi.fn() };
        const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
        const reserved = reserveComposerTab();
        expect(open).toHaveBeenCalledWith("about:blank", reserved!.name);
        expect(tab.opener).toBeNull();
        reserved!.close();
        expect(tab.close).toHaveBeenCalled();
    });

    it("reports a blocked popup", () => {
        vi.spyOn(window, "open").mockReturnValue(null);
        expect(reserveComposerTab()).toBeNull();
    });
});
