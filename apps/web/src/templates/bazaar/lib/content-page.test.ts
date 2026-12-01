import type { DesignDocument } from "@calibra/composer";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { addressLines, siteContact } from "./content-page";

describe("content page rules", () => {
    it("reads contact details from the footer's own blocks", () => {
        const design = {
            site: {
                zones: {
                    footer: [
                        {
                            id: "a",
                            type: "bazaar.footer_contact",
                            v: 1,
                            settings: { phones: ["02112345678"], email: "hi@shop.ir" },
                        },
                        {
                            id: "b",
                            type: "bazaar.footer_social",
                            v: 1,
                            settings: { links: [{ network: "instagram", handle: "shop" }] },
                        },
                    ],
                },
            },
        } as unknown as DesignDocument;
        const result = siteContact(design, "fa");
        assert.equal(result.contact?.phones.length, 1);
        assert.equal(result.contact?.email?.href, "mailto:hi@shop.ir");
        assert.equal(result.social[0]?.network, "instagram");
        assert.deepEqual(siteContact({ site: { zones: {} } } as unknown as DesignDocument, "fa"), { contact: null, social: [] });
    });

    it("lays the General settings address out as lines with the postcode apart", () => {
        assert.deepEqual(
            addressLines(
                { address_1: "خیابان آزادی", address_2: " ", city: "تهران", state: "تهران", postcode: "1234567890" },
                "fa",
            ),
            { lines: ["خیابان آزادی", "تهران"], postcode: "1234567890" },
        );
        assert.deepEqual(
            addressLines({ address_1: "خیابان", address_2: null, city: "کرج", state: "IR-30", postcode: null }, "fa", (code) =>
                code === "IR-30" ? "البرز" : null,
            ),
            { lines: ["خیابان", "کرج، البرز"], postcode: null },
        );
        assert.deepEqual(addressLines({ address_1: "x", address_2: null, city: null, state: "IR-99", postcode: null }, "en"), {
            lines: ["x"],
            postcode: null,
        });
        assert.equal(addressLines({ address_1: null, address_2: null, city: null, state: null, postcode: null }, "fa"), null);
        assert.equal(addressLines(null, "en"), null);
    });
});
