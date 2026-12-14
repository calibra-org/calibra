import { describe, expect, it } from "vitest";

import { checkPostDocument } from "./check";
import {
    EMBED_START_MAX,
    embedPageUrl,
    embedSrc,
    embedStart,
    embedThumb,
    isEmbedId,
    isEmbedProvider,
    parseEmbedUrl,
} from "./embed";

describe("parseEmbedUrl", () => {
    it.each([
        ["https://www.aparat.com/v/AbC12", { provider: "aparat", id: "AbC12" }],
        ["aparat.com/v/xyz987?playlist=1", { provider: "aparat", id: "xyz987" }],
        ["https://www.aparat.com/video/video/embed/videohash/AbC12/vt/frame", { provider: "aparat", id: "AbC12" }],
        ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", { provider: "youtube", id: "dQw4w9WgXcQ" }],
        ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90", { provider: "youtube", id: "dQw4w9WgXcQ", start: 90 }],
        ["https://youtu.be/dQw4w9WgXcQ?t=1m30s", { provider: "youtube", id: "dQw4w9WgXcQ", start: 90 }],
        ["youtube.com/shorts/dQw4w9WgXcQ", { provider: "youtube", id: "dQw4w9WgXcQ" }],
        ["https://m.youtube.com/watch?v=dQw4w9WgXcQ", { provider: "youtube", id: "dQw4w9WgXcQ" }],
        ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", { provider: "youtube", id: "dQw4w9WgXcQ" }],
        ["https://www.youtube.com/live/dQw4w9WgXcQ", { provider: "youtube", id: "dQw4w9WgXcQ" }],
        ["  https://youtu.be/dQw4w9WgXcQ  ", { provider: "youtube", id: "dQw4w9WgXcQ" }],
        ["https://youtu.be/dQw4w9WgXcQ?t=1h2m3s", { provider: "youtube", id: "dQw4w9WgXcQ", start: 3723 }],
        ["https://youtu.be/dQw4w9WgXcQ?t=0", { provider: "youtube", id: "dQw4w9WgXcQ" }],
        ["https://youtu.be/dQw4w9WgXcQ?t=junk", { provider: "youtube", id: "dQw4w9WgXcQ" }],
    ])("%s", (url, expected) => {
        expect(parseEmbedUrl(url)).toEqual(expected);
    });

    it.each([
        "",
        "   ",
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ extra",
        "ftp://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://www.aparat.com/AbC12",
        "https://www.youtube.com/watch?v=short",
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ"onload=',
        "https://www.youtube.com/channel/UC123",
        "https://vimeo.com/123456",
        "javascript:alert(1)",
        "data:text/html,<iframe>",
        "ftp://www.aparat.com/v/AbC12",
        "https://user:pass@www.aparat.com/v/AbC12",
        "https://evil.example/v/AbC12",
        "https://aparat.com.evil.example/v/AbC12",
        "https://www.aparat.com/v/ab",
        "https://www.aparat.com/v/a b",
        "https://www.aparat.com/",
    ])("refuses %j", (url) => {
        expect(parseEmbedUrl(url)).toBeNull();
    });
});

describe("parseEmbedUrl start offsets", () => {
    it.each([
        [`${EMBED_START_MAX}`, EMBED_START_MAX],
        [`${EMBED_START_MAX + 1}`, undefined],
        ["99h59m60s", undefined],
        ["0", undefined],
    ])("reads t=%s as %j, which the validator accepts", (t, start) => {
        const target = parseEmbedUrl(`https://youtu.be/dQw4w9WgXcQ?t=${t}`);
        expect(target?.start).toBe(start);
        expect(checkPostDocument({ type: "doc", content: [{ type: "embed", attrs: target }] }).issues).toEqual([]);
    });
});

describe("embed URLs", () => {
    it("builds the player from fixed templates", () => {
        expect(embedSrc("aparat", "AbC12")).toBe("https://www.aparat.com/video/video/embed/videohash/AbC12/vt/frame");
        expect(embedSrc("youtube", "dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
        expect(embedSrc("youtube", "dQw4w9WgXcQ", 90)).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90");
        expect(embedSrc("youtube", "dQw4w9WgXcQ", 90, true)).toBe(
            "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&start=90",
        );
        expect(embedSrc("youtube", "dQw4w9WgXcQ", undefined, true)).toBe(
            "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1",
        );
        expect(embedSrc("aparat", "AbC12", undefined, true)).toBe(
            "https://www.aparat.com/video/video/embed/videohash/AbC12/vt/frame?autoplay=true",
        );
        expect(embedPageUrl("aparat", "AbC12")).toBe("https://www.aparat.com/v/AbC12");
        expect(embedPageUrl("youtube", "dQw4w9WgXcQ")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
        expect(embedThumb("youtube", "dQw4w9WgXcQ")).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
        expect(embedThumb("aparat", "AbC12")).toBeNull();
    });

    it("checks ids per provider", () => {
        expect(isEmbedId("youtube", "dQw4w9WgXcQ")).toBe(true);
        expect(isEmbedId("youtube", "dQw4w9WgXc")).toBe(false);
        expect(isEmbedId("aparat", "x_y")).toBe(false);
        expect(isEmbedId("aparat", "a".repeat(32))).toBe(true);
        expect(isEmbedId("aparat", "a".repeat(33))).toBe(false);
    });

    it("knows the providers", () => {
        expect(isEmbedProvider("aparat")).toBe(true);
        expect(isEmbedProvider("youtube")).toBe(true);
        expect(isEmbedProvider("vimeo")).toBe(false);
        expect(isEmbedProvider(undefined)).toBe(false);
    });

    it("keeps a start offset only on YouTube, whole and within range, the way the validator stores it", () => {
        expect(embedStart("youtube", 90)).toBe(90);
        expect(embedStart("youtube", EMBED_START_MAX)).toBe(EMBED_START_MAX);
        expect(embedStart("aparat", 90)).toBeNull();
        expect(embedStart("youtube", 0)).toBeNull();
        expect(embedStart("youtube", -5)).toBeNull();
        expect(embedStart("youtube", 1.5)).toBeNull();
        expect(embedStart("youtube", EMBED_START_MAX + 1)).toBeNull();
        expect(embedStart("youtube", "90")).toBeNull();
        for (const start of [90, EMBED_START_MAX + 1, 1.5, -5]) {
            const attrs = { provider: "youtube", id: "dQw4w9WgXcQ", start };
            const { issues } = checkPostDocument({ type: "doc", content: [{ type: "embed", attrs }] });
            expect(issues.length === 0, String(start)).toBe(embedStart("youtube", start) !== null);
        }
    });
});
