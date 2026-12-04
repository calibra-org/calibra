import { describe, expect, it } from "vitest";

import en from "../../../../messages/en.json";
import fa from "../../../../messages/fa.json";

import { REPORT_CHROME } from "./report-chrome";

/** The persistent header titles and describes every report, so each one needs both strings in every locale. */
describe("REPORT_CHROME copy", () => {
    const catalogues = { fa, en } as const;
    for (const [locale, messages] of Object.entries(catalogues)) {
        const analytics = messages.Analytics as unknown as {
            reports: Record<string, string>;
            descriptions: Record<string, string>;
        };
        it.each(Object.keys(REPORT_CHROME))(`${locale} has a title and description for %s`, (id) => {
            expect(analytics.reports[id]).toBeTruthy();
            expect(analytics.descriptions[id]).toBeTruthy();
        });
    }
});
