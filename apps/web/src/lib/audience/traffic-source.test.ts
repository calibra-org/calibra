import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { classifyTrafficSource, referrerHost, type TrafficSource } from "#/lib/audience/traffic-source";

const SHOP = "electro.shops.example";

function source(referrer: string | null, search = ""): TrafficSource {
    return classifyTrafficSource({ referrer, search, shopHost: SHOP });
}

describe("classifyTrafficSource — referrers", () => {
    const cases: Array<[string, TrafficSource["source"], string | null]> = [
        ["https://www.google.com/", "search", "google"],
        ["https://www.google.co.uk/search?q=x", "search", "google"],
        ["https://google.com.tr/", "search", "google"],
        ["https://www.bing.com/search?q=gooshi", "search", "bing"],
        ["https://yandex.ru/search/?text=x", "search", "yandex"],
        ["https://zarebin.ir/search?q=x", "search", "zarebin"],
        ["https://l.instagram.com/?u=https%3A%2F%2Fshop", "social", "instagram"],
        ["https://www.instagram.com/", "social", "instagram"],
        ["https://t.me/someshop", "social", "telegram"],
        ["https://web.telegram.org/k/", "social", "telegram"],
        ["https://web.whatsapp.com/", "social", "whatsapp"],
        ["https://t.co/abc", "social", "x"],
        ["https://x.com/someone", "social", "x"],
        ["https://www.aparat.com/v/abc", "social", "aparat"],
        ["https://eitaa.com/shop", "social", "eitaa"],
        ["https://torob.com/p/123/", "marketplace", "torob"],
        ["https://emalls.ir/Shop/123", "marketplace", "emalls"],
        ["https://www.digikala.com/product/dkp-1/", "marketplace", "digikala"],
        ["https://basalam.com/x", "marketplace", "basalam"],
        ["https://mail.google.com/mail/u/0/", "campaign", "email"],
        ["https://blog.example.org/review", "referral", "blog.example.org"],
    ];
    for (const [referrer, category, name] of cases) {
        it(`classifies ${referrer}`, () => {
            const result = source(referrer);
            assert.equal(result.source, category, referrer);
            assert.equal(result.sourceName, name, referrer);
        });
    }

    it("does not mistake google look-alikes for search", () => {
        assert.equal(source("https://googleusercontent.com/x").source, "referral");
        assert.equal(source("https://notgoogle.com/").sourceName, "notgoogle.com");
    });

    it("treats no referrer, junk and the shop itself as direct", () => {
        for (const referrer of [null, "", "not a url", `https://${SHOP}/product/x`, `https://www.${SHOP}/`]) {
            assert.deepEqual(source(referrer), { source: "direct", sourceName: null, campaign: null }, String(referrer));
        }
    });

    it("reads android-app:// referrers from messengers and mail apps", () => {
        assert.deepEqual(source("android-app://org.telegram.messenger/"), {
            source: "social",
            sourceName: "telegram",
            campaign: null,
        });
        assert.equal(source("android-app://com.instagram.android").sourceName, "instagram");
        assert.equal(source("android-app://com.google.android.gm/").source, "campaign");
        assert.deepEqual(source("android-app://com.unknown.app/"), {
            source: "referral",
            sourceName: "com.unknown.app",
            campaign: null,
        });
    });
});

describe("classifyTrafficSource — UTM and click ids", () => {
    it("lets UTM win over the referrer", () => {
        const result = source("https://t.me/x", "?utm_source=torob&utm_medium=cpc&utm_campaign=yalda");
        assert.deepEqual(result, { source: "marketplace", sourceName: "torob", campaign: "yalda" });
    });

    it("files email and SMS media as campaigns, whatever the source says", () => {
        assert.deepEqual(source(null, "utm_source=calibra&utm_medium=sms&utm_campaign=order_shipped"), {
            source: "campaign",
            sourceName: "sms",
            campaign: "order_shipped",
        });
        assert.equal(source(null, "utm_source=newsletter&utm_medium=email").sourceName, "email");
    });

    it("maps a known site named in utm_source, by name or host", () => {
        assert.equal(source(null, "utm_source=Instagram&utm_medium=social").sourceName, "instagram");
        assert.equal(source(null, "utm_source=www.emalls.ir").source, "marketplace");
        assert.equal(source(null, "utm_source=google&utm_medium=cpc").source, "search");
    });

    it("keeps an unknown tagged source as a named campaign, cleaned", () => {
        assert.deepEqual(source(null, "utm_source=Partner Blog!&utm_campaign=  spring  "), {
            source: "campaign",
            sourceName: "partner-blog",
            campaign: "spring",
        });
    });

    it("recognises ad click ids without UTM", () => {
        assert.deepEqual(source(null, "gclid=abc"), { source: "search", sourceName: "google", campaign: null });
        assert.equal(source(null, "igshid=xyz").sourceName, "instagram");
        assert.equal(source(null, "?msclkid=1").sourceName, "bing");
    });
});

describe("referrerHost", () => {
    it("returns the www-less lowercase host or null", () => {
        assert.equal(referrerHost("https://WWW.Torob.com/p/1"), "torob.com");
        assert.equal(referrerHost("android-app://org.telegram.messenger/"), null);
        assert.equal(referrerHost("nonsense"), null);
        assert.equal(referrerHost(undefined), null);
    });
});
