import { type Issue, SHOP_LOCALES, type TextLocale } from "@raayti/composer";

/** The pure parts of the page publish dialog (`page-publish.tsx`). */

/** The languages a page's publish checks: those the shop serves, English only when the page has an English title. */
export function publishLocales(title: { en?: string | null }, served: readonly TextLocale[] = SHOP_LOCALES): TextLocale[] {
    return served.filter((locale) => locale !== "en" || Boolean(title.en?.trim()));
}

/** The section an issue points at (`[…, "zones", zone, index, …]`), from the page body. */
export function issueSectionId(issue: Issue, zones: Record<string, { id: string }[]>): string | null {
    const at = issue.path.indexOf("zones");
    if (at < 0) return null;
    const zone = issue.path[at + 1];
    const index = issue.path[at + 2];
    if (typeof zone !== "string" || typeof index !== "number") return null;
    return zones[zone]?.[index]?.id ?? null;
}

/** One row of the "fix these first" list: a section (or the whole page) and how many blanks it has, per language. */
export interface IssueGroup {
    code: Issue["code"];
    sectionId: string | null;
    locale: TextLocale;
    count: number;
}

/** Issues grouped per section, code and language (in first-seen order), so ten blanks are one row. */
export function groupIssues(issues: readonly Issue[], zones: Record<string, { id: string }[]>): IssueGroup[] {
    const groups = new Map<string, IssueGroup>();
    for (const issue of issues) {
        const sectionId = issueSectionId(issue, zones);
        const locale = issue.params?.locale === "en" ? "en" : "fa";
        const key = `${issue.code}|${sectionId ?? ""}|${locale}`;
        const group = groups.get(key);
        if (group) group.count += 1;
        else groups.set(key, { code: issue.code, sectionId, locale, count: 1 });
    }
    return [...groups.values()];
}
