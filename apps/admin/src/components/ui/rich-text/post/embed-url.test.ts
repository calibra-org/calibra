import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
    EMBED_ID_PATTERNS,
    embedPageUrl,
    embedStart,
    embedThumb,
    formatEmbedStart,
    isEmbedId,
    parseEmbedStart,
    parseEmbedUrl,
} from "./embed-url";

/** The composer's committed schema fixture (see `post-model.parity.test.ts`). */
const FIXTURE = join(__dirname, "../../../../../../../packages/composer/src/post/post-schema.fixture.json");

const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
    embedIdPatterns: Record<string, string>;
    embedCases: { url: string; expected: { provider: string; id: string; start?: number } | null }[];
};

describe("embed-url parity with post-schema.fixture.json", () => {
    it("uses the composer's id patterns", () => {
        expect(Object.fromEntries(Object.entries(EMBED_ID_PATTERNS).map(([key, value]) => [key, value.source]))).toEqual(
            fixture.embedIdPatterns,
        );
    });

    it("parses every fixture address like the composer", () => {
        expect(fixture.embedCases.length).toBeGreaterThan(0);
        for (const { url, expected } of fixture.embedCases) expect(parseEmbedUrl(url), url).toEqual(expected);
    });
});

describe("parseEmbedUrl", () => {
    it.each([
        "",
        "   ",
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ extra",
        "ftp://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com/channel/dQw4w9WgXcQ",
        "https://www.aparat.com/AbC12",
    ])("refuses %j", (input) => {
        expect(parseEmbedUrl(input)).toBeNull();
    });

    it("reads YouTube /embed, /live and youtu.be with start times", () => {
        expect(parseEmbedUrl("https://www.youtube.com/live/dQw4w9WgXcQ")).toEqual({ provider: "youtube", id: "dQw4w9WgXcQ" });
        expect(parseEmbedUrl("https://youtu.be/dQw4w9WgXcQ?t=1h2m3s")).toEqual({
            provider: "youtube",
            id: "dQw4w9WgXcQ",
            start: 3723,
        });
        expect(parseEmbedUrl("https://youtu.be/dQw4w9WgXcQ?t=0")).toEqual({ provider: "youtube", id: "dQw4w9WgXcQ" });
        expect(parseEmbedUrl("https://youtu.be/dQw4w9WgXcQ?t=junk")).toEqual({ provider: "youtube", id: "dQw4w9WgXcQ" });
    });
});

describe("embed helpers", () => {
    it("checks ids per provider", () => {
        expect(isEmbedId("aparat", "AbC12")).toBe(true);
        expect(isEmbedId("aparat", "ab")).toBe(false);
        expect(isEmbedId("youtube", "dQw4w9WgXcQ")).toBe(true);
        expect(isEmbedId("youtube", "AbC12")).toBe(false);
    });

    it("builds the page and thumbnail addresses", () => {
        expect(embedPageUrl("aparat", "AbC12")).toBe("https://www.aparat.com/v/AbC12");
        expect(embedPageUrl("youtube", "dQw4w9WgXcQ")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
        expect(embedThumb("youtube", "dQw4w9WgXcQ")).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
        expect(embedThumb("aparat", "AbC12")).toBeNull();
    });

    it("keeps a start offset only on YouTube and within range", () => {
        expect(embedStart("youtube", 90)).toBe(90);
        expect(embedStart("aparat", 90)).toBeNull();
        expect(embedStart("youtube", 0)).toBeNull();
        expect(embedStart("youtube", 1.5)).toBeNull();
        expect(embedStart("youtube", 360_000)).toBeNull();
        expect(embedStart("youtube", "90")).toBeNull();
    });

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
    ] as const)("reads the typed start %j", (input, expected) => {
        expect(parseEmbedStart(input)).toBe(expected);
    });

    it("prints a start time back the way it is typed", () => {
        expect(formatEmbedStart(90)).toBe("1:30");
        expect(formatEmbedStart(3723)).toBe("1:02:03");
        expect(parseEmbedStart(formatEmbedStart(3723))).toBe(3723);
    });
});
