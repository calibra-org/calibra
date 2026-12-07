import { describe, expect, it } from "vitest";

import { redact, redactValue } from "./redact.ts";

describe("redact", () => {
    it.each([
        ["raayti_mpt_AbC123def456", "raayti_[redacted]"],
        ["Bearer mat_abc-DEF_1", "Bearer mat_[redacted]"],
        ["mrt_x mga_y rat_z", "mrt_[redacted] mga_[redacted] rat_[redacted]"],
        ["key sk-ant-api03-XYZ", "key sk-ant-[redacted]"],
    ])("%s", (input, output) => {
        expect(redact(input)).toBe(output);
    });

    it("leaves ordinary words alone", () => {
        expect(redact("format_date and primary_key")).toBe("format_date and primary_key");
    });

    it("redacts nested values", () => {
        expect(redactValue({ a: ["raayti_mpt_secret"] })).toEqual({ a: ["raayti_[redacted]"] });
    });
});
