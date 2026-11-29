import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    type AddressDraft,
    addressFieldFor,
    addressPayload,
    draftFromAddress,
    emptyAddressDraft,
    formatAddressLine,
    ownerHasName,
    preselectAddress,
    validateAddressDraft,
    validateAddressField,
} from "#/lib/address";
import { parseDeliverTo, serializeDeliverTo } from "#/lib/deliver-to";

function valid(overrides: Partial<AddressDraft> = {}): AddressDraft {
    return {
        ...emptyAddressDraft({ firstName: "مریم", lastName: "رضایی", phone: "+989121112233" }),
        regionId: 24,
        cityId: 301,
        city: "تهران",
        addressLine1: "خیابان ولیعصر، کوچه یاس",
        plaque: "12",
        postcode: "1965843311",
        ...overrides,
    };
}

describe("address form validation", () => {
    it("accepts a complete address", () => {
        assert.deepEqual(validateAddressDraft(valid()), {});
    });

    it("postal code: 10 digits, Persian digits fine, no leading zero, not one repeated digit", () => {
        assert.equal(validateAddressField("postcode", valid({ postcode: "۱۹۶۵۸۴۳۳۱۱" })), null);
        assert.equal(validateAddressField("postcode", valid({ postcode: "12345" })), "postcode");
        assert.equal(validateAddressField("postcode", valid({ postcode: "1111111111" })), "postcode");
        assert.equal(validateAddressField("postcode", valid({ postcode: "0123456789" })), "postcode");
        assert.equal(
            validateAddressField("postcode", valid({ postcode: "19658-43311" })),
            null,
            "a dash is tolerated and stripped",
        );
        assert.equal(validateAddressField("postcode", valid({ postcode: "" })), "postcodeRequired");
    });

    it("recipient phone must be an Iranian mobile", () => {
        assert.equal(validateAddressField("phone", valid({ phone: "۰۹۳۵۱۲۳۴۵۶۷" })), null);
        assert.equal(validateAddressField("phone", valid({ phone: "+989121234567" })), null);
        assert.equal(validateAddressField("phone", valid({ phone: "02188776655" })), "phone");
        assert.equal(validateAddressField("phone", valid({ phone: "" })), "phoneRequired");
    });

    it("needs a province, a city (picked or typed) and a street; the plaque is optional", () => {
        assert.equal(validateAddressField("regionId", valid({ regionId: null })), "provinceRequired");
        assert.equal(validateAddressField("city", valid({ cityId: null, city: "" })), "cityRequired");
        assert.equal(validateAddressField("city", valid({ cityId: null, city: "لواسان" })), null);
        assert.equal(validateAddressField("addressLine1", valid({ addressLine1: "خ" })), "streetRequired");
        assert.equal(validateAddressField("plaque", valid({ plaque: "" })), null);
        assert.equal(validateAddressField("plaque", valid({ plaque: "  " })), null);
        assert.equal(validateAddressField("plaque", valid({ plaque: "۴۵/۱" })), null);
        assert.equal(validateAddressField("plaque", valid({ plaque: "abc" })), "plaque", "a typed plaque must still be a number");
        assert.deepEqual(validateAddressDraft(valid({ plaque: "", unit: "" })), {});
        assert.equal(addressPayload(valid({ plaque: "" })).plaque, null);
    });

    it("an 'other' label needs a name", () => {
        assert.equal(validateAddressField("label", valid({ labelKind: "other", label: "" })), "labelRequired");
        assert.equal(validateAddressField("label", valid({ labelKind: "other", label: "خانهٔ مادر" })), null);
    });

    it("prefills the recipient from the owner in local mobile form, as 'I'm the recipient'", () => {
        const draft = emptyAddressDraft({ firstName: "علی", lastName: "کریمی", phone: "+989351234567" });
        assert.equal(draft.phone, "09351234567");
        assert.equal(draft.firstName, "علی");
        assert.equal(draft.recipientIsSelf, true);
        assert.equal(addressPayload(draft).recipient_is_self, true);
    });

    it("a guest's draft has no self recipient; a nameless owner's must type their name once", () => {
        assert.equal(emptyAddressDraft().recipientIsSelf, false);
        const nameless = emptyAddressDraft({ firstName: "", lastName: "", phone: "+989351234567" });
        assert.equal(nameless.recipientIsSelf, true);
        assert.equal(validateAddressField("firstName", nameless), "required");
        assert.equal(validateAddressField("lastName", nameless), "required");
        assert.equal(validateAddressField("phone", nameless), null);
    });

    it("ownerHasName needs both name parts", () => {
        assert.equal(ownerHasName({ firstName: "علی", lastName: "کریمی", phone: "" }), true);
        assert.equal(ownerHasName({ firstName: "علی", lastName: " ", phone: "" }), false);
        assert.equal(ownerHasName(null), false);
    });

    it("maps API field errors back onto form fields", () => {
        assert.equal(addressFieldFor("shipping_address.postcode"), "postcode");
        assert.equal(addressFieldFor("city_id"), "city");
        assert.equal(addressFieldFor("company"), null);
    });

    it("builds the API payload with ASCII digits and E.164-ready phone", () => {
        const body = addressPayload(valid({ plaque: "۱۲", unit: "۳", postcode: "۱۹۶۵۸۴۳۳۱۱", phone: "۰۹۱۲۱۱۱۲۲۳۳" }));
        assert.equal(body.plaque, "12");
        assert.equal(body.unit, "3");
        assert.equal(body.postcode, "1965843311");
        assert.equal(body.phone, "09121112233");
        assert.equal(body.label, null);
        assert.equal(body.country, "IR");
    });
});

describe("saved addresses", () => {
    const home = { id: "1", label_kind: "home", is_default: true, last_used_at: null, city: "تهران" };
    const work = { id: "2", label_kind: "work", is_default: false, last_used_at: "2026-11-20T10:00:00Z", city: "تهران" };
    const mom = {
        id: "3",
        label_kind: "other",
        label: "مادر",
        is_default: false,
        last_used_at: "2026-11-28T10:00:00Z",
        city: "کرج",
    };

    it("preselects the deliver-to choice, else the last used, else the default", () => {
        assert.equal(preselectAddress([home, work, mom], "2")?.id, "2");
        assert.equal(preselectAddress([home, work, mom], "999")?.id, "3");
        assert.equal(preselectAddress([home, { ...work, last_used_at: null }])?.id, "1");
        assert.equal(preselectAddress([]), null);
    });

    it("formats the card line with plaque and unit in Persian digits", () => {
        const line = formatAddressLine(
            { id: 1, city: "تهران", address_line_1: "خیابان ولیعصر", plaque: "12", unit: "3" },
            "تهران",
            { plaque: "پلاک", unit: "واحد" },
            "fa",
        );
        assert.equal(line, "تهران، خیابان ولیعصر، پلاک ۱۲، واحد ۳");
    });

    it("round-trips a saved address into an editable draft", () => {
        const draft = draftFromAddress({ id: 3, label_kind: null, label: "مادر", phone: "+989121112233", region_id: 30 });
        assert.equal(draft.labelKind, "other");
        assert.equal(draft.phone, "09121112233");
        assert.equal(draft.regionId, 30);
        assert.equal(draft.recipientIsSelf, false);
    });

    it("reopens an address addressed to the owner with 'I'm the recipient' ticked", () => {
        const owner = { firstName: "مریم", lastName: "رضایی", phone: "09121112233" };
        const mine = { id: 4, first_name: "مریم", last_name: "رضایی", phone: "+989121112233" };
        assert.equal(draftFromAddress(mine, owner).recipientIsSelf, true);
        assert.equal(draftFromAddress({ ...mine, first_name: "سارا" }, owner).recipientIsSelf, false);
    });
});

describe("deliver-to cookie", () => {
    it("round-trips a guest choice and a saved address", () => {
        const guest = { addressId: null, regionId: 24, cityId: 301, cityName: "تهران" };
        assert.deepEqual(parseDeliverTo(serializeDeliverTo(guest)), guest);
        const saved = { addressId: "42", regionId: null, cityId: null, cityName: null };
        assert.deepEqual(parseDeliverTo(serializeDeliverTo(saved)), saved);
    });

    it("reads garbage as nothing chosen", () => {
        assert.deepEqual(parseDeliverTo("%7Bnot-json"), { addressId: null, regionId: null, cityId: null, cityName: null });
        assert.equal(parseDeliverTo(encodeURIComponent(JSON.stringify({ a: "1; DROP", r: -4 }))).addressId, null);
    });
});
