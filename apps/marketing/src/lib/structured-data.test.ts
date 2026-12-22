import { describe, expect, it } from "vitest";

import { siteGraph } from "./structured-data";

const graph = siteGraph({ base: new URL("https://raayti.com"), name: "رایتی" });
const node = (type: string) => graph["@graph"].find((entry) => entry["@type"] === type);

describe("the site's JSON-LD (PLAN P6.3)", () => {
    it("holds the Organization, the WebSite and the SoftwareApplication, linked by @id", () => {
        expect(graph["@graph"].map((entry) => entry["@type"])).toEqual(["Organization", "WebSite", "SoftwareApplication"]);
        expect(node("Organization")?.["@id"]).toBe("https://raayti.com/#org");
        expect(node("WebSite")).toMatchObject({ inLanguage: "fa", publisher: { "@id": "https://raayti.com/#org" } });
        expect(node("SoftwareApplication")).toMatchObject({ operatingSystem: "Web", applicationCategory: "BusinessApplication" });
    });

    it("states no price or rating the site cannot back, and the brand's own icon as the logo", () => {
        const text = JSON.stringify(graph);
        expect(text).not.toMatch(/"offers"|"Offer"|"price|aggregateRating|SearchAction/);
        expect(node("Organization")).toHaveProperty("logo", `${node("Organization")?.url}brand/icon-512-maskable.png`);
    });
});
