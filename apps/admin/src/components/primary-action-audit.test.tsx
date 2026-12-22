import { findVisiblePrimaries } from "@raayti/panel-kit/primary-action-audit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The runtime half of the one-primary rule (design-system spec §7.2): which primaries count. jsdom
 * has no layout, so every element is treated as visible unless it is `hidden`.
 */
beforeEach(() => {
    vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
        const hidden = this.closest("[hidden]") !== null;
        return { length: hidden ? 0 : 1 } as DOMRectList;
    });
});

afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
});

const primary = (label: string, extra = "") => `<button data-slot="button" data-variant="primary" ${extra}>${label}</button>`;

describe("findVisiblePrimaries", () => {
    it("counts enabled, visible primaries on the page", () => {
        document.body.innerHTML = `${primary("Add")}${primary("Save")}<button data-slot="button" data-variant="secondary">x</button>`;
        expect(findVisiblePrimaries(document).map((el) => el.textContent)).toEqual(["Add", "Save"]);
    });

    it("skips disabled primaries (a pristine save renders as secondary)", () => {
        document.body.innerHTML = `${primary("Add")}${primary("Save", "disabled")}`;
        expect(findVisiblePrimaries(document)).toHaveLength(1);
    });

    it("skips primaries that say why they are off (`aria-disabled`)", () => {
        document.body.innerHTML = `${primary("Add")}${primary("Save", 'aria-disabled="true"')}`;
        expect(findVisiblePrimaries(document).map((el) => el.textContent)).toEqual(["Add"]);
    });

    it("skips popovers, menus, hidden and inert subtrees", () => {
        document.body.innerHTML = `${primary("Add")}
            <div data-slot="popover-content">${primary("Apply")}</div>
            <div data-slot="select-popup">${primary("Pick")}</div>
            <div hidden>${primary("Hidden")}</div>
            <div inert>${primary("Behind")}</div>`;
        expect(findVisiblePrimaries(document).map((el) => el.textContent)).toEqual(["Add"]);
    });

    it("scopes to the topmost open dialog while one is open", () => {
        document.body.innerHTML = `${primary("Add")}
            <div role="dialog">${primary("Create")}</div>`;
        expect(findVisiblePrimaries(document).map((el) => el.textContent)).toEqual(["Create"]);
    });
});
