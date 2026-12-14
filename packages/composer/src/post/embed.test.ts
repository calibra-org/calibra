import { describe, expect, it } from "vitest";

import { checkPostDocument } from "./check";
import { EMBED_START_MAX, embedPageUrl, embedSrc, embedThumb, isEmbedId, parseEmbedUrl } from "./embed";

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
    ])("%s", (url, expected) => {
        expect(parseEmbedUrl(url)).toEqual(expected);
    });

    it.each([
        "",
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
});
