import { toEnglishDigits } from "@raayti/shared/digits";
import { describe, expect, it } from "vitest";

import { support, supportChannels, supportPublished, telHref } from "./support";

describe("support channels", () => {
    it("publishes nothing until the owner supplies a real number", () => {
        expect(support.phone).toBeNull();
        expect(supportPublished()).toBe(false);
        expect(supportChannels()).toEqual([]);
    });

    it.each(["۰۲۱ ۱۲۳۴ ۵۶۷۸", "021-1234-5678", "+98 21 1234 5678"])("dials exactly the digits %s shows", (display) => {
        const href = telHref(display);
        expect(href.startsWith("tel:")).toBe(true);
        expect(href.slice(4).replace("+", "")).toBe(toEnglishDigits(display).replace(/\D/g, ""));
    });

    it("lists phone, Bale and Telegram in order, each only when present", () => {
        const channels = supportChannels({ phone: "۰۲۱ ۱۲۳۴ ۵۶۷۸", bale: "raayti", telegram: null });
        expect(channels.map((channel) => channel.key)).toEqual(["phone", "bale"]);
        expect(channels[0]!.href).toBe("tel:02112345678");
        expect(channels[1]!.display).toBe("@raayti");
    });
});
