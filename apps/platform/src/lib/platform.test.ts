/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { modKeyLabel } from "./platform";

describe("modKeyLabel", () => {
    it.each([
        [{ userAgentData: { platform: "macOS" } }, "⌘"],
        [{ platform: "MacIntel" }, "⌘"],
        [{ platform: "iPhone" }, "⌘"],
        [{ userAgentData: { platform: "Windows" } }, "Ctrl"],
        [{ platform: "Linux x86_64" }, "Ctrl"],
        [{}, "Ctrl"],
        [undefined, "Ctrl"],
    ])("maps %j to %s", (nav, expected) => {
        expect(modKeyLabel(nav)).toBe(expected);
    });

    it("prefers userAgentData over the legacy platform string", () => {
        expect(modKeyLabel({ userAgentData: { platform: "Windows" }, platform: "MacIntel" })).toBe("Ctrl");
    });
});
