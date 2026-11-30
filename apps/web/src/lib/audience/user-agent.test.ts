import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { classifyVisitor, isBotUserAgent, isPrefetchRequest, type VisitorClass } from "#/lib/audience/user-agent";

const UA = {
    androidChrome:
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
    androidTabletChrome:
        "Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    samsung:
        "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
    iphoneSafari:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
    iphoneChrome:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.88 Mobile/15E148 Safari/604.1",
    iphoneInstagram:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.40.92",
    ipad: "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
    macSafari:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
    windowsChrome:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    windowsEdge:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.2478.80",
    windowsFirefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0",
    linuxFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0",
    opera: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36 OPR/109.0.0.0",
    operaMobile:
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 OPR/82.0.4342.79",
    firefoxAndroid: "Mozilla/5.0 (Android 14; Mobile; rv:125.0) Gecko/125.0 Firefox/125.0",
    chromebook: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
};

function expectClass(actual: VisitorClass, device: string, os: string, browser: string, label: string) {
    assert.deepEqual(actual, { device, os, browser }, label);
}

describe("classifyVisitor from the User-Agent alone", () => {
    const cases: Array<[keyof typeof UA, string, string, string]> = [
        ["androidChrome", "mobile", "android", "chrome"],
        ["androidTabletChrome", "tablet", "android", "chrome"],
        ["samsung", "mobile", "android", "samsung"],
        ["iphoneSafari", "mobile", "ios", "safari"],
        ["iphoneChrome", "mobile", "ios", "chrome"],
        ["iphoneInstagram", "mobile", "ios", "other"],
        ["ipad", "tablet", "ios", "safari"],
        ["macSafari", "desktop", "macos", "safari"],
        ["windowsChrome", "desktop", "windows", "chrome"],
        ["windowsEdge", "desktop", "windows", "edge"],
        ["windowsFirefox", "desktop", "windows", "firefox"],
        ["linuxFirefox", "desktop", "linux", "firefox"],
        ["opera", "desktop", "windows", "opera"],
        ["operaMobile", "mobile", "android", "opera"],
        ["firefoxAndroid", "mobile", "android", "firefox"],
        ["chromebook", "desktop", "other", "chrome"],
    ];
    for (const [key, device, os, browser] of cases) {
        it(`classifies ${key}`, () => {
            expectClass(classifyVisitor({ userAgent: UA[key] }), device, os, browser, key);
        });
    }

    it("treats an iPad asking for the desktop site (Mac UA + touch) as an iOS tablet", () => {
        expectClass(classifyVisitor({ userAgent: UA.macSafari, touchPoints: 5 }), "tablet", "ios", "safari", "ipad desktop");
        expectClass(classifyVisitor({ userAgent: UA.macSafari, touchPoints: 0 }), "desktop", "macos", "safari", "real mac");
    });

    it("never guesses: an unknown UA is a desktop with other OS and browser", () => {
        expectClass(classifyVisitor({ userAgent: "SomethingNew/1.0 (Unknown OS)" }), "desktop", "other", "other", "unknown");
        expectClass(classifyVisitor({ userAgent: null }), "desktop", "other", "other", "null");
    });
});

describe("classifyVisitor with Client Hints", () => {
    it("trusts Sec-CH-UA-Mobile over a reduced UA", () => {
        const result = classifyVisitor({
            userAgent: UA.windowsChrome,
            chMobile: "?1",
            chPlatform: '"Android"',
            chUa: '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
        });
        expectClass(result, "mobile", "android", "chrome", "hints win");
    });

    it("reads an Android ?0 as a tablet", () => {
        const result = classifyVisitor({ userAgent: UA.androidChrome, chMobile: "?0", chPlatform: '"Android"' });
        expectClass(result, "tablet", "android", "chrome", "android ?0");
    });

    it("takes the OS from Sec-CH-UA-Platform and the browser from the brand list", () => {
        const result = classifyVisitor({
            userAgent: UA.windowsChrome,
            chMobile: "?0",
            chPlatform: '"macOS"',
            chUa: '"Chromium";v="124", "Microsoft Edge";v="124", "Not-A.Brand";v="99"',
        });
        expectClass(result, "desktop", "macos", "edge", "mac edge");
    });

    it("falls back to the UA when the brand list is generic", () => {
        const result = classifyVisitor({
            userAgent: UA.samsung,
            chMobile: "?1",
            chPlatform: '"Android"',
            chUa: '"Chromium";v="121", "Not A(Brand";v="99"',
        });
        expectClass(result, "mobile", "android", "samsung", "samsung ua");
    });

    it("ignores an unknown platform hint and keeps the UA's OS", () => {
        const result = classifyVisitor({ userAgent: UA.linuxFirefox, chPlatform: '"Unknown"' });
        expectClass(result, "desktop", "linux", "firefox", "unknown platform");
    });
});

describe("isBotUserAgent", () => {
    it("flags crawlers, preview fetchers, headless browsers and HTTP libraries", () => {
        for (const ua of [
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
            "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
            "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)",
            "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
            "TelegramBot (like TwitterBot)",
            "WhatsApp/2.23.20.0",
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/124.0.0.0 Safari/537.36",
            "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0 Mobile Safari/537.36 Chrome-Lighthouse",
            "python-requests/2.31.0",
            "curl/8.4.0",
            "Go-http-client/1.1",
            "axios/1.6.8",
            "",
        ]) {
            assert.equal(isBotUserAgent(ua), true, ua);
        }
        assert.equal(isBotUserAgent(null), true, "missing UA");
    });

    it("lets real browsers through", () => {
        for (const ua of Object.values(UA)) assert.equal(isBotUserAgent(ua), false, ua);
    });
});

describe("isPrefetchRequest", () => {
    const headers = (values: Record<string, string>) => (name: string) => values[name] ?? null;

    it("detects browser prefetch / prerender and Next router prefetch", () => {
        assert.equal(isPrefetchRequest(headers({ "sec-purpose": "prefetch" })), true);
        assert.equal(isPrefetchRequest(headers({ "sec-purpose": "prefetch;prerender" })), true);
        assert.equal(isPrefetchRequest(headers({ purpose: "prefetch" })), true);
        assert.equal(isPrefetchRequest(headers({ "x-moz": "prefetch" })), true);
        assert.equal(isPrefetchRequest(headers({ "next-router-prefetch": "1" })), true);
    });

    it("passes an ordinary request", () => {
        assert.equal(isPrefetchRequest(headers({ "content-type": "application/json" })), false);
    });
});
