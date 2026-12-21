import { describe, expect, it } from "vitest";

import { attachmentProblem, DEFAULT_ATTACHMENT_LIMITS, effectiveType, isImageType, needsPrivacyNote } from "./attachments";

const MB = 1024 * 1024;

/** What the composer refuses before uploading (`docs/support.md` §2 step 7). */
describe("attachments", () => {
    it("reads the type from the extension when the browser sends none", () => {
        expect(effectiveType({ name: "trace.HAR", type: "" })).toBe("application/har+json");
        expect(effectiveType({ name: "debug.log", type: "application/octet-stream" })).toBe("text/plain");
        expect(effectiveType({ name: "shot.png", type: "image/png" })).toBe("image/png");
        expect(effectiveType({ name: "noext", type: "" })).toBe("");
    });

    it.each([
        [{ name: "a.png", type: "image/png", size: MB }, 0, null],
        [{ name: "a.png", type: "image/png", size: MB }, 5, "count"],
        [{ name: "a.svg", type: "image/svg+xml", size: 10 }, 0, "type"],
        [{ name: "a.exe", type: "application/x-msdownload", size: 10 }, 0, "type"],
        [{ name: "a.pdf", type: "application/pdf", size: 20 * MB + 1 }, 0, "size"],
        [{ name: "a.pdf", type: "application/pdf", size: 20 * MB }, 4, null],
    ] as const)("%j with %i queued → %s", (file, count, problem) => {
        expect(attachmentProblem(file, count, DEFAULT_ATTACHMENT_LIMITS)).toBe(problem);
    });

    it("flags HAR and log files for the privacy note", () => {
        expect(needsPrivacyNote({ name: "x.har", type: "" })).toBe(true);
        expect(needsPrivacyNote({ name: "server.log", type: "text/plain" })).toBe(true);
        expect(needsPrivacyNote({ name: "notes.txt", type: "text/plain" })).toBe(false);
    });

    it("knows images", () => {
        expect(isImageType("image/webp")).toBe(true);
        expect(isImageType("application/pdf")).toBe(false);
    });
});
