import { describe, expect, it } from "vitest";

import { formatEmbedStart, parseEmbedStart, readEmbedAttrs } from "./embed-attrs";

describe("typed start time", () => {
    it.each([
        ["", null],
        ["0", null],
        ["90", 90],
        ["۹۰", 90],
        ["1:30", 90],
        ["1:02:03", 3723],
        ["1:3", undefined],
        ["1:60", undefined],
        ["a", undefined],
        ["1:2:3:4", undefined],
        ["100:00:00", undefined],
    ] as const)("reads %j", (input, expected) => {
        expect(parseEmbedStart(input)).toBe(expected);
    });

    it("prints a start time back the way it is typed", () => {
        expect(formatEmbedStart(90)).toBe("1:30");
        expect(formatEmbedStart(3723)).toBe("1:02:03");
        expect(parseEmbedStart(formatEmbedStart(3723))).toBe(3723);
    });
});

describe("readEmbedAttrs", () => {
    it("keeps a valid video with its caption and YouTube start", () => {
        expect(readEmbedAttrs({ provider: "youtube", id: "dQw4w9WgXcQ", caption: "تماشا", start: 90, src: "x" })).toEqual({
            provider: "youtube",
            id: "dQw4w9WgXcQ",
            caption: "تماشا",
            start: 90,
        });
    });

    it("drops an empty caption and a start the server would refuse", () => {
        expect(readEmbedAttrs({ provider: "aparat", id: "AbC12", caption: "  ", start: 90 })).toEqual({
            provider: "aparat",
            id: "AbC12",
        });
        expect(readEmbedAttrs({ provider: "youtube", id: "dQw4w9WgXcQ", start: 1.5 })).toEqual({
            provider: "youtube",
            id: "dQw4w9WgXcQ",
        });
    });

    it("is null for a broken copy", () => {
        expect(readEmbedAttrs({ provider: "vimeo", id: "123" })).toBeNull();
        expect(readEmbedAttrs({ provider: "youtube", id: "short" })).toBeNull();
        expect(readEmbedAttrs({ provider: "aparat", id: null })).toBeNull();
    });
});
