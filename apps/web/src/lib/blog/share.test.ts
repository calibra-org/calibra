import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { shareHref, shareNetworks } from "./share";

describe("share", () => {
    test("Persian readers get Telegram and WhatsApp; English adds X", () => {
        assert.deepEqual(shareNetworks("fa"), ["telegram", "whatsapp"]);
        assert.deepEqual(shareNetworks("en"), ["telegram", "whatsapp", "x"]);
    });

    test("builds each network's share address with the URL and title encoded", () => {
        const url = "https://shop.test/blog/راهنما?a=1&b=2";
        assert.equal(
            shareHref("telegram", url, "راهنما & نکته"),
            `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent("راهنما & نکته")}`,
        );
        assert.equal(shareHref("whatsapp", url, "T"), `https://wa.me/?text=${encodeURIComponent(`T ${url}`)}`);
        assert.ok(shareHref("x", url, "T").startsWith("https://x.com/intent/post?url="));
    });
});
