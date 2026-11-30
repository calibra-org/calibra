import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { initialOverlayState, type OverlayAction, overlayReducer, type OverlayState } from "#/templates/bazaar/lib/overlay-state";

type Alert = "price_drop" | "back_in_stock";

const run = (...actions: OverlayAction<Alert>[]): OverlayState<Alert> =>
    actions.reduce(overlayReducer<Alert>, initialOverlayState<Alert>());

describe("overlayReducer", () => {
    it("starts closed with no payload", () => {
        assert.deepEqual(initialOverlayState(), { open: false, payload: null, session: 0 });
    });

    it("keeps the payload through the exit animation and releases it once settled", () => {
        const closing = run({ type: "open", payload: "price_drop" }, { type: "close" });
        assert.deepEqual(closing, { open: false, payload: "price_drop", session: 1 });
        assert.deepEqual(overlayReducer(closing, { type: "settled", open: false }), {
            open: false,
            payload: null,
            session: 1,
        });
    });

    it("swaps to a new payload and a new session when reopened mid-exit", () => {
        const state = run({ type: "open", payload: "price_drop" }, { type: "close" }, { type: "open", payload: "back_in_stock" });
        assert.deepEqual(state, { open: true, payload: "back_in_stock", session: 2 });
    });

    it("starts a new session when reopened mid-exit with the same payload", () => {
        const state = run({ type: "open", payload: "price_drop" }, { type: "close" }, { type: "open", payload: "price_drop" });
        assert.deepEqual(state, { open: true, payload: "price_drop", session: 2 });
    });

    it("ignores a stale exit-complete that lands after a reopen", () => {
        const reopened = run(
            { type: "open", payload: "price_drop" },
            { type: "close" },
            { type: "open", payload: "back_in_stock" },
        );
        assert.equal(overlayReducer(reopened, { type: "settled", open: false }), reopened);
    });

    it("ignores the enter-complete event", () => {
        const open = run({ type: "open", payload: "price_drop" });
        assert.equal(overlayReducer(open, { type: "settled", open: true }), open);
    });

    it("returns the same state for a repeated open with the same payload and for closing twice", () => {
        const open = run({ type: "open", payload: "price_drop" });
        assert.equal(overlayReducer(open, { type: "open", payload: "price_drop" }), open);
        const closed = overlayReducer(open, { type: "close" });
        assert.equal(overlayReducer(closed, { type: "close" }), closed);
    });

    it("swaps the payload in place when opened with another one while open", () => {
        const state = run({ type: "open", payload: "price_drop" }, { type: "open", payload: "back_in_stock" });
        assert.deepEqual(state, { open: true, payload: "back_in_stock", session: 2 });
    });
});
