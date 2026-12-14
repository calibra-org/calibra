import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { initialSaveState, type SaveState, type SaveStatus } from "#/lib/posts/save-state";

import fa from "../../../../messages/fa.json";

import { SaveStatePill } from "./save-state-pill";

/** The autosave pill speaks to screen readers only when the operator has something to do. */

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

function show(status: SaveStatus) {
    const state: SaveState = { ...initialSaveState(null), status };
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <SaveStatePill state={state} onRetry={() => undefined} />
            </NextIntlClientProvider>,
        ),
    );
    return {
        live: container.querySelector("[aria-live]")!,
        pill: container.querySelector("[data-testid=post-save-state]")!,
    };
}

describe("SaveStatePill", () => {
    it("keeps the routine save cycle out of the live region", () => {
        for (const status of ["dirty", "saving", "saved", "idle"] as const) {
            const { live, pill } = show(status);
            expect(pill.textContent).toContain(fa.PostEditor.save[status]);
            expect(pill.hasAttribute("aria-live")).toBe(false);
            expect(live.textContent).toBe("");
        }
    });

    it("announces a failed, offline or conflicting save", () => {
        for (const status of ["error", "offline", "conflict"] as const) {
            expect(show(status).live.textContent).toBe(fa.PostEditor.save[status]);
        }
    });
});
