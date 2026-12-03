import { describe, expect, it, vi } from "vitest";

import { workbenchRowOpen } from "./workbench-list-parts";

/** The parts module renders the shared empty state, whose link action needs a Next router this suite lacks. */
vi.mock("#/lib/i18n/navigation", () => ({ Link: () => null }));

function table() {
    const tbody = document.createElement("tbody");
    tbody.innerHTML = `
        <tr data-row-id="7"><td><span id="name">قرمز</span></td><td><button id="edit">edit</button></td><td><input id="check" type="checkbox"></td></tr>
        <tr><td><span id="expanded">جزئیات</span></td></tr>`;
    return tbody;
}

describe("workbenchRowOpen", () => {
    it("opens the row a click lands in, by its data-row-id", () => {
        const onOpen = vi.fn();
        const tbody = table();
        workbenchRowOpen(onOpen)({ target: tbody.querySelector("#name") });
        expect(onOpen).toHaveBeenCalledWith(7);
    });

    it("never opens from a control, or from a row without an id", () => {
        const onOpen = vi.fn();
        const tbody = table();
        const handler = workbenchRowOpen(onOpen);
        handler({ target: tbody.querySelector("#edit") });
        handler({ target: tbody.querySelector("#check") });
        handler({ target: tbody.querySelector("#expanded") });
        expect(onOpen).not.toHaveBeenCalled();
    });
});
