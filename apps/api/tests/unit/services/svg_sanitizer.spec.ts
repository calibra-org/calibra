import { test } from "@japa/runner";
import sharp from "sharp";

import { contentDispositionFor } from "#services/media_storage";
import { InvalidSvgError, isSvgPayload, sanitizeSvg } from "#services/svg_sanitizer";

/** Sanitize a string and return the resulting document as a string. */
function clean(svg: string): string {
    return sanitizeSvg(Buffer.from(svg, "utf8")).toString("utf8");
}

/** Wrap inner markup in a namespaced SVG root. */
function svg(inner: string, rootAttrs = ""): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"${rootAttrs}>${inner}</svg>`;
}

/** Assert sanitizing throws an {@link InvalidSvgError} with the given reason. */
function assertRejected(
    assert: { fail(message: string): never; equal(a: unknown, b: unknown): void },
    input: Buffer | string,
    reason: string,
) {
    try {
        sanitizeSvg(typeof input === "string" ? Buffer.from(input, "utf8") : input);
    } catch (error) {
        if (!(error instanceof InvalidSvgError)) throw error;
        assert.equal(error.reason, reason);
        return;
    }
    assert.fail(`expected InvalidSvgError(${reason})`);
}

test.group("sanitizeSvg — stripped payloads", () => {
    test("removes <script> elements and their content", ({ assert }) => {
        const out = clean(
            svg(`<script>alert(1)</script><script xlink:href="https://evil.test/x.js"/><rect width="1" height="1"/>`),
        );
        assert.notInclude(out.toLowerCase(), "script");
        assert.notInclude(out, "alert");
        assert.include(out, "<rect");
    });

    test("removes every event-handler attribute", ({ assert }) => {
        const out = clean(
            svg(
                `<rect width="1" height="1" onclick="alert(2)" onmouseover="alert(3)"/><g ONFOCUSIN="alert(4)"/>`,
                ` onload="alert(1)"`,
            ),
        );
        assert.notMatch(out, /\son[a-z]+=/i);
        assert.notInclude(out, "alert");
    });

    test("removes javascript: and external hrefs from links", ({ assert }) => {
        const out = clean(
            svg(
                `<a href="javascript:alert(1)"><rect width="1" height="1"/></a><a xlink:href="java&#x09;script:alert(2)"><circle r="1"/></a><a href="https://evil.test/"><path d="M0 0"/></a>`,
            ),
        );
        assert.notInclude(out, "javascript");
        assert.notInclude(out, "evil.test");
        assert.notMatch(out, /href=/);
        assert.include(out, "<circle");
    });

    test("removes <foreignObject> with embedded HTML", ({ assert }) => {
        const out = clean(
            svg(
                `<foreignObject width="100" height="100"><body xmlns="http://www.w3.org/1999/xhtml"><iframe src="javascript:alert(1)"></iframe><img src="x" onerror="alert(2)"/></body></foreignObject><rect width="1" height="1"/>`,
            ),
        );
        assert.notMatch(out, /foreignobject|iframe|<img|<body|onerror/i);
        assert.include(out, "<rect");
    });

    test("drops external <use> and <image> references", ({ assert }) => {
        const out = clean(
            svg(
                `<use href="https://evil.test/sprite.svg#icon"/><use xlink:href="//evil.test/a.svg#b"/><image href="http://evil.test/track.png" width="1" height="1"/><image xlink:href="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" width="1" height="1"/>`,
            ),
        );
        assert.notInclude(out, "evil.test");
        assert.notInclude(out, "image/svg+xml");
        assert.notMatch(out, /href=/);
    });

    test("strips entity declarations without expanding them (XXE / billion laughs)", ({ assert }) => {
        const out = clean(
            `<?xml version="1.0"?><?xml-stylesheet href="https://evil.test/x.css"?><!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd"><!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;">]>` +
                svg(`<text>&xxe;&lol2;</text>`),
        );
        assert.notMatch(out, /DOCTYPE|ENTITY|xml-stylesheet|evil\.test|file:/);
        assert.notInclude(out, "root:");
        assert.notInclude(out, "lollol");
        assert.include(out, "<text>");
    });

    test("removes animation elements that could rewrite href at runtime", ({ assert }) => {
        const out = clean(
            svg(
                `<a><animate attributeName="href" values="javascript:alert(1)"/><set attributeName="xlink:href" to="javascript:alert(2)"/><rect width="1" height="1"/></a>`,
            ),
        );
        assert.notMatch(out, /animate|<set|javascript/);
    });

    test("neutralizes external url() references in attributes, style attributes and <style>", ({ assert }) => {
        const out = clean(
            svg(
                `<style>@import url(https://evil.test/a.css); .a { fill: url(https://evil.test/p.svg#x); } .b { fill: url(#grad); }</style><rect class="a" fill="url(http://evil.test/f#g)" style="filter:url('https://evil.test/f.svg#f');stroke:red" width="1" height="1"/>`,
            ),
        );
        assert.notInclude(out, "evil.test");
        assert.notInclude(out, "@import");
        assert.include(out, "url(#grad)");
        assert.include(out, "stroke:red");
    });
});

test.group("sanitizeSvg — rejected payloads", () => {
    test("rejects markup whose root is not <svg>", ({ assert }) => {
        assertRejected(assert, `<html><body><script>alert(1)</script></body></html>`, "not_svg");
        assertRejected(assert, `<?xml version="1.0"?><note><to>x</to></note>`, "not_svg");
    });

    test("rejects bytes that are not text", async ({ assert }) => {
        const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#f00" } })
            .png()
            .toBuffer();
        assertRejected(assert, png, "not_text");
    });

    test("rejects plain text and empty input", ({ assert }) => {
        assertRejected(assert, "hello world", "not_svg");
        assertRejected(assert, "", "not_svg");
    });

    test("rejects documents with more than one root", ({ assert }) => {
        assertRejected(assert, `<svg></svg><svg></svg>`, "not_svg");
        assertRejected(assert, `<svg></svg><script>alert(1)</script>trailing`, "not_svg");
    });
});

test.group("sanitizeSvg — benign SVG is preserved", () => {
    test("keeps paths, gradients, internal <use> refs, filters and inline rasters", async ({ assert }) => {
        const input = svg(
            `<defs><linearGradient id="grad" x1="0" x2="1"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient><filter id="blur"><feGaussianBlur stdDeviation="1"/></filter><path id="tri" d="M0 0 L10 0 L5 10 Z"/></defs><rect width="20" height="20" fill="url(#grad)" filter="url(#blur)"/><use href="#tri" x="5"/><use xlink:href="#tri" y="5"/><image width="1" height="1" xlink:href="data:image/png;base64,iVBORw0KGgo="/><text x="1" y="1">a &amp; b &lt; c</text>`,
            ` width="20" height="20" viewBox="0 0 20 20"`,
        );
        const out = clean(input);
        assert.match(
            out,
            /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink"/,
        );
        assert.include(out, 'viewBox="0 0 20 20"');
        assert.include(out, '<linearGradient id="grad"');
        assert.include(out, '<stop offset="1" stop-color="#00f"/>');
        assert.include(out, '<feGaussianBlur stdDeviation="1"/>');
        assert.include(out, '<path id="tri" d="M0 0 L10 0 L5 10 Z"/>');
        assert.include(out, 'fill="url(#grad)"');
        assert.include(out, '<use href="#tri" x="5"/>');
        assert.include(out, '<use xlink:href="#tri" y="5"/>');
        assert.include(out, 'xlink:href="data:image/png;base64,iVBORw0KGgo="');
        assert.include(out, "a &amp; b &lt; c");

        /** Still a renderable SVG with the same intrinsic size — and well-formed XML (librsvg is strict). */
        const meta = await sharp(Buffer.from(out)).metadata();
        assert.equal(meta.format, "svg");
        assert.equal(meta.width, 20);
        assert.equal(meta.height, 20);
    });

    test("accepts a UTF-8 BOM, XML declaration, comments and a public DOCTYPE", ({ assert }) => {
        const out = clean(
            `﻿<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generator: Illustrator -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n${svg('<circle cx="5" cy="5" r="4"/>')}`,
        );
        assert.include(out, '<circle cx="5" cy="5" r="4"/>');
        assert.notInclude(out, "DOCTYPE");
    });

    test("adds the SVG namespace when the source omitted it", ({ assert }) => {
        const out = clean(`<svg width="4" height="4"><rect width="4" height="4"/></svg>`);
        assert.include(out, '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4">');
    });
});

test.group("isSvgPayload", () => {
    const markup = Buffer.from(svg("<rect/>"));

    test("trusts an SVG claim from MIME or extension", ({ assert }) => {
        assert.isTrue(isSvgPayload(Buffer.from("anything"), "image/svg+xml", null));
        assert.isTrue(isSvgPayload(Buffer.from("anything"), "IMAGE/SVG+XML", ".bin"));
        assert.isTrue(isSvgPayload(Buffer.from("anything"), null, ".SVG"));
    });

    test("sniffs SVG disguised as a raster image", ({ assert }) => {
        assert.isTrue(isSvgPayload(markup, "image/png", ".png"));
        assert.isTrue(isSvgPayload(markup, null, ".jpg"));
        assert.isTrue(isSvgPayload(Buffer.from(`  <?xml version="1.0"?><x/>`), "image/gif", null));
    });

    test("sniffs an SVG root behind a non-image claim", ({ assert }) => {
        assert.isTrue(isSvgPayload(Buffer.from(`<?xml version="1.0"?><!-- c -->${svg("")}`), "text/xml", ".xml"));
        assert.isTrue(isSvgPayload(markup, "application/octet-stream", ".bin"));
    });

    test("leaves real rasters and non-SVG documents alone", async ({ assert }) => {
        const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#0f0" } })
            .png()
            .toBuffer();
        assert.isFalse(isSvgPayload(png, "image/png", ".png"));
        assert.isFalse(isSvgPayload(Buffer.from("hello world\n"), "text/plain", ".txt"));
        assert.isFalse(isSvgPayload(Buffer.from("<!doctype html><html><body><svg></svg></body></html>"), "text/html", ".html"));
    });
});

test.group("contentDispositionFor", () => {
    test("serves images inline and every other type as an attachment", ({ assert }) => {
        for (const mime of ["image/svg+xml", "image/webp", "image/gif", "IMAGE/PNG"]) {
            assert.equal(contentDispositionFor(mime), "inline", mime);
        }
        for (const mime of ["text/html", "application/xhtml+xml", "text/xml", "application/pdf", "text/plain", null]) {
            assert.equal(contentDispositionFor(mime), "attachment", String(mime));
        }
    });
});
