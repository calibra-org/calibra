import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { matchesOption } from "./option-search";

describe("matchesOption", () => {
    it("finds a label by the start of any of its words", () => {
        assert.ok(matchesOption("خراسان رضوی", "رضوی"));
        assert.ok(matchesOption("خراسان رضوی", "رض خرا"));
        assert.ok(!matchesOption("تهران", "رضوی"));
    });
    it("reads Arabic letters, spacing and digits of any script the same", () => {
        assert.ok(matchesOption("کرمانشاه", "كرمان"));
        assert.ok(matchesOption("چهارمحال و بختیاری", "چهار محال"));
        assert.ok(matchesOption("۱۳۷۲", "1372"));
    });
    it("shows everything before a word is typed", () => {
        assert.ok(matchesOption("قم", "  "));
    });
});
