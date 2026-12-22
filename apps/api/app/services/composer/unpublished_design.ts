import { defaultDesign } from "@raayti/composer";
import type { DesignDocument, TemplateManifest } from "@raayti/composer";

import { themeFromBranding } from "#services/composer/theme_projection";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The home of a shop that still shows its sample products, as the ids of the template's default
 * sections. The full default home repeats eight products in six half-empty rails; these show each of
 * them once or twice: the hero, a banner per category, and the whole catalogue.
 */
const SAMPLE_HOME_SECTIONS: ReadonlySet<string> = new Set(["d_hero", "d_pair_upper", "d_newest_rail", "d_recently_viewed"]);

/** Whether the current shop still has a product marked as a sample (`docs/samples.md`). */
export async function showsSamples(): Promise<boolean> {
    const row = await currentTrx()
        .from("sample_records as r")
        .join("products as p", "p.id", "r.entity_id")
        .where("r.tenant_id", String(currentTenantId()))
        .where("r.entity_kind", "product")
        .whereNull("p.deleted_at")
        .select("r.id")
        .first();
    return row !== null && row !== undefined;
}

/**
 * What a shop that never published a design renders, and what its first draft starts from: the
 * template's default composition, or the short sample home while the sample products are in. It is
 * computed, never stored, so it does not count as the merchant's design and goes with the samples.
 */
export async function unpublishedDesign(
    manifest: TemplateManifest,
    shopName: string,
): Promise<{ document: DesignDocument; isStarter: boolean }> {
    const document = defaultDesign(manifest, await themeFromBranding(manifest, shopName));
    const { home } = document.pages;
    const main = home?.zones.main?.filter((section) => SAMPLE_HOME_SECTIONS.has(section.id)) ?? [];
    if (main.length < SAMPLE_HOME_SECTIONS.size || !(await showsSamples())) return { document, isStarter: false };
    return {
        document: { ...document, pages: { ...document.pages, home: { ...home, zones: { ...home.zones, main } } } },
        isStarter: true,
    };
}
