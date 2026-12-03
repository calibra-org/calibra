import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { verifySignature } from "#/lib/revalidate/verify";

import { isStaffDevice, signStaffDevice, staffOrderSignature } from "./staff-device";

const SECRET = "s".repeat(40);
const HOST = "electro.raayti.com";

describe("staff device (D21)", () => {
    it("recognises only a value this server signed for the same host", () => {
        const value = signStaffDevice(HOST, 1_796_000_000, SECRET);
        assert.equal(isStaffDevice(value, HOST, SECRET), true);
        assert.equal(isStaffDevice(value, "ELECTRO.raayti.com", SECRET), true, "host case does not matter");
        assert.equal(isStaffDevice(value, "other.raayti.com", SECRET), false, "another shop's host");
        assert.equal(isStaffDevice(value, HOST, "o".repeat(40)), false, "another key");
        const [, issued, digest] = value.split(".");
        assert.equal(isStaffDevice(`v1.${Number(issued) + 1}.${digest}`, HOST, SECRET), false, "a moved issue time");
        assert.equal(isStaffDevice("v1.1.x", HOST, SECRET), false);
        assert.equal(isStaffDevice("staff", HOST, SECRET), false);
        assert.equal(isStaffDevice(undefined, HOST, SECRET), false);
        assert.equal(isStaffDevice(value, null, SECRET), false);
    });

    it("signs the staff-order header the way the API verifies it, and nothing without a secret", () => {
        const header = staffOrderSignature(1_796_000_000, SECRET);
        assert.equal(verifySignature(SECRET, header, "raayti-staff-order", 1_796_000_000), null);
        assert.equal(verifySignature(SECRET, header, "something-else", 1_796_000_000), "mismatch");
        assert.equal(staffOrderSignature(1_796_000_000, null), null);
    });
});
