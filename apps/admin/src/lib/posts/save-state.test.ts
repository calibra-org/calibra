import { describe, expect, it } from "vitest";

import {
    crashBufferKey,
    hasUnsavedWork,
    initialSaveState,
    offersRecovery,
    readCrashBuffer,
    retryDelay,
    sameDraft,
    type SaveEvent,
    saveReducer,
    type SaveState,
} from "./save-state";

function run(events: SaveEvent[], from: SaveState = initialSaveState()): SaveState {
    return events.reduce(saveReducer, from);
}

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

describe("saveReducer", () => {
    it("walks idle → dirty → saving → saved", () => {
        expect(run([{ type: "change" }]).status).toBe("dirty");
        expect(run([{ type: "change" }, { type: "start" }]).status).toBe("saving");
        const saved = run([{ type: "change" }, { type: "start" }, { type: "success", savedAt: "2026-12-14T10:00:00Z" }]);
        expect(saved).toEqual({ status: "saved", savedAt: "2026-12-14T10:00:00Z", queued: false, attempt: 0 });
    });

    it("queues one follow-up when a change lands during a save", () => {
        const during = run([{ type: "change" }, { type: "start" }, { type: "change" }, { type: "change" }]);
        expect(during).toMatchObject({ status: "saving", queued: true });
        expect(saveReducer(during, { type: "success", savedAt: null })).toMatchObject({ status: "dirty", queued: false });
    });

    it("returns the same state for a change that changes nothing, so a keystroke re-renders nothing", () => {
        const dirty = saveReducer(initialSaveState(), { type: "change" });
        expect(saveReducer(dirty, { type: "change" })).toBe(dirty);
        const queued = saveReducer(saveReducer(dirty, { type: "start" }), { type: "change" });
        expect(queued).toMatchObject({ status: "saving", queued: true });
        expect(saveReducer(queued, { type: "change" })).toBe(queued);
    });

    it("keeps the last known save time when the server sends none", () => {
        const state = run([{ type: "change" }, { type: "start" }, { type: "success", savedAt: null }], initialSaveState("t0"));
        expect(state.savedAt).toBe("t0");
    });

    it("counts failed attempts and resets them on success", () => {
        const failed = run([
            { type: "change" },
            { type: "start" },
            { type: "failure", kind: "offline" },
            { type: "start" },
            { type: "failure", kind: "error" },
        ]);
        expect(failed).toMatchObject({ status: "error", attempt: 2 });
        expect(run([{ type: "start" }, { type: "success", savedAt: null }], failed).attempt).toBe(0);
    });

    it("stops in conflict: changes queue, a start is ignored, reset clears it", () => {
        const conflict = run([{ type: "change" }, { type: "start" }, { type: "failure", kind: "conflict" }]);
        expect(conflict).toMatchObject({ status: "conflict", queued: true });
        expect(run([{ type: "change" }, { type: "start" }], conflict).status).toBe("conflict");
        expect(saveReducer(conflict, { type: "reset", savedAt: "t1" })).toEqual(initialSaveState("t1"));
    });
});

describe("hasUnsavedWork", () => {
    it.each([
        ["idle", false],
        ["saved", false],
        ["dirty", true],
        ["saving", true],
        ["error", true],
        ["offline", true],
    ] as const)("%s → %s", (status, expected) => {
        expect(hasUnsavedWork({ ...initialSaveState(), status })).toBe(expected);
    });

    it("counts a conflict's queued edits", () => {
        expect(hasUnsavedWork({ ...initialSaveState(), status: "conflict", queued: true })).toBe(true);
        expect(hasUnsavedWork({ ...initialSaveState(), status: "conflict", queued: false })).toBe(false);
    });
});

describe("retryDelay", () => {
    it("backs off 2, 5, 15, then 30 seconds", () => {
        expect([0, 1, 2, 3, 4, 9].map(retryDelay)).toEqual([2000, 2000, 5000, 15_000, 30_000, 30_000]);
    });
});

describe("sameDraft", () => {
    it("ignores key order and a missing vs empty English title", () => {
        const a = { document: { content: [], type: "doc" }, title: { fa: "سلام", en: "" } };
        const b = { document: { type: "doc", content: [] }, title: { fa: "سلام " } };
        expect(sameDraft(a, b)).toBe(true);
    });

    it("sees a changed body or title", () => {
        expect(sameDraft({ document: doc("a"), title: { fa: "x" } }, { document: doc("b"), title: { fa: "x" } })).toBe(false);
        expect(sameDraft({ document: doc("a"), title: { fa: "x" } }, { document: doc("a"), title: { fa: "y" } })).toBe(false);
    });
});

describe("crash buffer", () => {
    const entry = { postId: 7, revision: 3, at: 1, document: doc("local"), title: { fa: "عنوان" } };

    it("keys per shop and post", () => {
        expect(crashBufferKey("volta", 7)).toBe("raayti:post-draft:volta:7");
    });

    it("reads only a well-formed entry for the same post", () => {
        expect(readCrashBuffer(entry, 7)).toEqual(entry);
        expect(readCrashBuffer(entry, 8)).toBeNull();
        expect(readCrashBuffer({ ...entry, title: "x" }, 7)).toBeNull();
        expect(readCrashBuffer(undefined, 7)).toBeNull();
    });

    it("offers a newer-or-equal, different entry back", () => {
        const server = { revision: 3, document: doc("server"), title: { fa: "عنوان" } };
        expect(offersRecovery(entry, server)).toBe(true);
        expect(offersRecovery(entry, { ...server, revision: 4 })).toBe(false);
        expect(offersRecovery(entry, { ...server, document: doc("local") })).toBe(false);
    });
});
