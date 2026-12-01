import { describe, expect, it } from "vitest";

import { formatPhone, normalizeEmail, normalizePhone } from "./contact";
import { MAX_SEAL_SNIPPET, parseSealSnippet, readSeal, sealVerifyUrl } from "./seals";
import { normalizeSocial, socialUrl } from "./social";

/** Real, public snippets (Digikala, Divar, a current eNamad generator output). */
const ENAMAD_SNIPPET = `<a referrerpolicy='origin' target='_blank' href='https://trustseal.enamad.ir/?id=382892&Code=eCXutN3fhP65ENbdy0gZFNzsFVimIVml'><img referrerpolicy='origin' src='https://trustseal.enamad.ir/logo.aspx?id=382892&Code=eCXutN3fhP65ENbdy0gZFNzsFVimIVml' alt='' style='cursor:pointer' code='eCXutN3fhP65ENbdy0gZFNzsFVimIVml'></a>`;
const SAMANDEHI_SNIPPET = `<img referrerpolicy='origin' id='rgvjfukzapfufukzesgtsizp' style='cursor:pointer' onclick='window.open("https://logo.samandehi.ir/Verify.aspx?id=365609&p=xlaogvkadshwgvkaobpdpfvl", "Popup","toolbar=no, scrollbars=no, location=no, statusbar=no, menubar=no, resizable=0, width=450, height=630, top=30")' alt='logo-samandehi' src='https://logo.samandehi.ir/logo.aspx?id=365609&p=qftiwlbqujynwlbqlymabsiy'/>`;
const ECUNION_SNIPPET = `<img src="/your/ecunion.png" onclick="window.open('https://ecunion.ir/verify/divar.ir?token=44770755b49ddd059bcd','Popup','toolbar=no, location=no, statusbar=no, menubar=no, scrollbars=1, resizable=0, width=580, height=600, top=30')" style="cursor:pointer">`;

describe("trust seal snippets", () => {
    it("extracts only the identifiers from each provider's official snippet", () => {
        expect(parseSealSnippet("enamad", ENAMAD_SNIPPET)).toEqual({
            provider: "enamad",
            id: "382892",
            code: "eCXutN3fhP65ENbdy0gZFNzsFVimIVml",
        });
        expect(parseSealSnippet("samandehi", SAMANDEHI_SNIPPET)).toEqual({
            provider: "samandehi",
            id: "365609",
            code: "xlaogvkadshwgvkaobpdpfvl",
        });
        expect(parseSealSnippet("ecunion", ECUNION_SNIPPET)).toEqual({
            provider: "ecunion",
            id: "divar.ir",
            code: "44770755b49ddd059bcd",
        });
    });

    it("reads a bare verification URL, entity-encoded ampersands and the lower-case `code=` spelling", () => {
        expect(parseSealSnippet("enamad", "https://Trustseal.eNamad.ir/?id=19077&amp;code=sScdOJOzhFxtcEqkjP7P")).toEqual({
            provider: "enamad",
            id: "19077",
            code: "sScdOJOzhFxtcEqkjP7P",
        });
        expect(parseSealSnippet("ecunion", "https://www.ecunion.ir/verify/WWW.Digikala.com?token=35858775acf0232a8063")).toEqual({
            provider: "ecunion",
            id: "digikala.com",
            code: "35858775acf0232a8063",
        });
    });

    it("refuses hostile or foreign input", () => {
        const hostile = [
            `<a href="https://trustseal.enamad.ir.evil.com/?id=19077&Code=sScdOJOzhFxtcEqkjP7P">x</a>`,
            `<a href="https://evil.com/?u=https://trustseal.enamad.ir">x</a>`,
            `<a href="https://user:pw@trustseal.enamad.ir/?id=19077&Code=sScdOJOzhFxtcEqkjP7P">x</a>`,
            `<a href="https://trustseal.enamad.ir/?id=19077&Code=sScdOJ<script>alert(1)</script>">x</a>`,
            `<a href="https://trustseal.enamad.ir/?id=19077%22onerror%3D&Code=sScdOJOzhFxtcEqkjP7P">x</a>`,
            `<img src="https://trustseal.enamad.ir/logo.aspx?id=19077&Code=sScdOJOzhFxtcEqkjP7P">`,
            "",
            "<".repeat(MAX_SEAL_SNIPPET + 1),
        ];
        for (const text of hostile) expect(parseSealSnippet("enamad", text)).toBeNull();
        /** A script wrapped around a real URL yields the identifiers and nothing else (never the markup). */
        expect(
            parseSealSnippet(
                "enamad",
                `<a href="javascript:alert(1)//https://trustseal.enamad.ir/?id=19077&Code=sScdOJOzhFxtcEqkjP7P" onclick="steal()">x</a>`,
            ),
        ).toEqual({ provider: "enamad", id: "19077", code: "sScdOJOzhFxtcEqkjP7P" });
        expect(parseSealSnippet("enamad", 42)).toBeNull();
        expect(parseSealSnippet("enamad", SAMANDEHI_SNIPPET)).toBeNull();
        expect(parseSealSnippet("samandehi", SAMANDEHI_SNIPPET.replace("Verify.aspx", "logo.aspx"))).toBeNull();
        expect(
            parseSealSnippet("ecunion", "https://ecunion.ir/verify/divar.ir%2F..%2Fevil?token=44770755b49ddd059bcd"),
        ).toBeNull();
    });

    it("stays fast on pathological input", () => {
        const started = performance.now();
        parseSealSnippet("enamad", `https://${"a".repeat(3900)}`);
        parseSealSnippet("enamad", "https://trustseal.enamad.ir/?".padEnd(3990, "&id="));
        expect(performance.now() - started).toBeLessThan(200);
    });

    it("validates typed identifiers per provider", () => {
        expect(readSeal("enamad", "۱۹۰۷۷", "sScdOJOzhFxtcEqkjP7P")).toEqual({
            provider: "enamad",
            id: "19077",
            code: "sScdOJOzhFxtcEqkjP7P",
        });
        expect(readSeal("enamad", "19077", "short")).toBeNull();
        expect(readSeal("samandehi", "28177", "uiwkmcsirfthjyoejyoe")).not.toBeNull();
        expect(readSeal("samandehi", "28177", "uiwkmcsirfthjyoe")).toBeNull();
        expect(readSeal("ecunion", "digikala.com/../x", "35858775acf0232a8063")).toBeNull();
        expect(readSeal("ecunion", "digikala.com", "ZZ858775acf0232a8063")).toBeNull();
    });

    it("builds the verification URL from the provider's template", () => {
        expect(sealVerifyUrl({ provider: "enamad", id: "19077", code: "sScdOJOzhFxtcEqkjP7P" })).toBe(
            "https://trustseal.enamad.ir/?id=19077&Code=sScdOJOzhFxtcEqkjP7P",
        );
        expect(sealVerifyUrl({ provider: "samandehi", id: "28177", code: "uiwkmcsirfthjyoejyoe" })).toBe(
            "https://logo.samandehi.ir/Verify.aspx?id=28177&p=uiwkmcsirfthjyoejyoe",
        );
        expect(sealVerifyUrl({ provider: "ecunion", id: "digikala.com", code: "35858775acf0232a8063" })).toBe(
            "https://ecunion.ir/verify/digikala.com?token=35858775acf0232a8063",
        );
    });
});

describe("social profiles", () => {
    it.each([
        ["instagram", "@volta.shop", "volta.shop", "https://www.instagram.com/volta.shop/"],
        ["instagram", "https://www.instagram.com/volta.shop/?hl=fa", "volta.shop", "https://www.instagram.com/volta.shop/"],
        ["telegram", "t.me/volta_shop", "volta_shop", "https://t.me/volta_shop"],
        ["whatsapp", "۰۹۱۲ ۱۲۳ ۴۵۶۷", "989121234567", "https://wa.me/989121234567"],
        ["whatsapp", "https://api.whatsapp.com/send?phone=989121234567", "989121234567", "https://wa.me/989121234567"],
        ["aparat", "https://www.aparat.com/volta", "volta", "https://www.aparat.com/volta"],
        [
            "linkedin",
            "https://www.linkedin.com/company/volta-shop/",
            "company/volta-shop",
            "https://www.linkedin.com/company/volta-shop/",
        ],
        ["linkedin", "volta-shop", "company/volta-shop", "https://www.linkedin.com/company/volta-shop/"],
        ["x", "https://twitter.com/VoltaShop", "VoltaShop", "https://x.com/VoltaShop"],
        ["bale", "https://ble.ir/volta_shop", "volta_shop", "https://ble.ir/volta_shop"],
        ["eitaa", "eitaa.com/volta_shop", "volta_shop", "https://eitaa.com/volta_shop"],
        ["rubika", "@volta_shop", "volta_shop", "https://rubika.ir/volta_shop"],
    ] as const)("%s: %s", (network, input, handle, url) => {
        expect(normalizeSocial(network, input)).toBe(handle);
        expect(socialUrl({ network, handle })).toBe(url);
    });

    it.each([
        ["instagram", "https://instagram.com.evil.com/volta"],
        ["instagram", "https://www.instagram.com/p/Cx12/"],
        ["telegram", "https://t.me/joinchat/abc"],
        ["telegram", "javascript:alert(1)"],
        ["x", "this handle is too long"],
        ["whatsapp", "call me"],
        ["eitaa", "<script>"],
        ["linkedin", "https://www.linkedin.com/feed/"],
    ] as const)("refuses %s: %s", (network, input) => {
        expect(normalizeSocial(network, input)).toBeNull();
    });
});

describe("contact values", () => {
    it.each([
        ["021-61930000", "02161930000", "021-6193 0000"],
        ["(021) 6193 0000", "02161930000", "021-6193 0000"],
        ["09121234567", "09121234567", "0912 123 4567"],
        ["+98 912 123 4567", "09121234567", "0912 123 4567"],
        ["00989121234567", "09121234567", "0912 123 4567"],
        ["۱۶۹۰", "1690", "1690"],
        ["+44 20 7946 0958", "+442079460958", "+442079460958"],
    ])("phone %s", (input, normalized, formatted) => {
        expect(normalizePhone(input)).toBe(normalized);
        expect(formatPhone(normalized)).toBe(formatted);
    });

    it.each(["", "12", "abc", "0912-123-45678-9", "tel:0912", "1".repeat(40)])("refuses phone %s", (input) => {
        expect(normalizePhone(input)).toBeNull();
    });

    it("emails", () => {
        expect(normalizeEmail("help@Volta.IR")).toBe("help@volta.ir");
        for (const bad of ["help", "@volta.ir", "a@@b.ir", "a@b", "a..b@c.ir", "a@-b.ir", "a@b.i1", "a b@c.ir", "<a>@b.ir"]) {
            expect(normalizeEmail(bad)).toBeNull();
        }
    });
});
