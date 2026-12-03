import { test } from "@japa/runner";

import { snapshotVariantTerms, VARIANT_TERMS_KEY, variantLabel, withVariantTerms } from "#services/order_variant_terms";

/** The pure half of `variant_label`: reading, writing and joining a line's variant terms. */
test.group("order variant terms", () => {
    test("joins the terms in attribute order", ({ assert }) => {
        assert.equal(
            variantLabel([
                { attribute: "رنگ", term: "مشکی" },
                { attribute: "حافظه", term: "128GB" },
            ]),
            "مشکی / 128GB",
        );
        assert.isNull(variantLabel([]));
        assert.isNull(variantLabel(null));
    });

    test("reads terms from a snapshot and ignores older or malformed ones", ({ assert }) => {
        assert.deepEqual(snapshotVariantTerms({ [VARIANT_TERMS_KEY]: [{ attribute: "رنگ", term: "سفید" }] }), [
            { attribute: "رنگ", term: "سفید" },
        ]);
        assert.isNull(snapshotVariantTerms({}));
        assert.isNull(snapshotVariantTerms(null));
        assert.isNull(snapshotVariantTerms({ [VARIANT_TERMS_KEY]: "سفید" }));
        assert.isNull(snapshotVariantTerms({ [VARIANT_TERMS_KEY]: [{ attribute: "رنگ", term: "" }] }));
    });

    test("writes terms beside the snapshot's other keys, and leaves a simple line alone", ({ assert }) => {
        assert.deepEqual(withVariantTerms({ gift: true }, [{ attribute: "رنگ", term: "آبی" }]), {
            gift: true,
            [VARIANT_TERMS_KEY]: [{ attribute: "رنگ", term: "آبی" }],
        });
        assert.deepEqual(withVariantTerms({ gift: true }, undefined), { gift: true });
        assert.deepEqual(withVariantTerms(null, []), {});
    });
});
