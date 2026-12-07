import { describe, expect, it } from "vitest";

import { createLogger } from "./log";
import { redact, redactText } from "./redact";

describe("redaction", () => {
    it.each([
        [`Bearer mat_${"a".repeat(43)}`, "Bearer mat_[redacted]"],
        [`token raayti_mpt_${"b".repeat(46)} end`, "token raayti_mpt_[redacted] end"],
        ["assertion mga_abc.def-ghi", "assertion mga_[redacted]"],
        ["key sk-ant-api03-xyz", "key sk-ant-[redacted]"],
        ["no secrets here", "no secrets here"],
    ])("%s", (raw, expected) => {
        expect(redactText(raw)).toBe(expected);
    });

    it("blanks secret keys and headers at any depth and survives cycles", () => {
        const value: Record<string, unknown> = {
            headers: { Authorization: "Bearer x", "X-Raayti-Mcp-Service": "s", accept: "json" },
            nested: { access_token: "t", note: `see mat_${"c".repeat(43)}` },
            error: new Error(`failed with mga_secret`),
        };
        value.self = value;
        expect(redact(value)).toEqual({
            headers: { Authorization: "[redacted]", "X-Raayti-Mcp-Service": "[redacted]", accept: "json" },
            nested: { access_token: "[redacted]", note: "see mat_[redacted]" },
            error: { name: "Error", message: "failed with mga_[redacted]" },
            self: "[cut]",
        });
    });

    it("never writes a token through the logger", () => {
        const lines: string[] = [];
        const logger = createLogger("debug", (line) => lines.push(line));
        logger.info(`call with mat_${"d".repeat(43)}`, { authorization: "Bearer raayti_mpt_zzz" });
        expect(lines.join("\n")).not.toMatch(/mat_d|raayti_mpt_zzz/);
    });
});
