import "server-only";
import { zoneSections } from "@raayti/composer";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";

import { type ZoneShapes, zoneShapes } from "#/composer/runtime/render-zone";
import { resolveDesign } from "#/composer/runtime/resolve-design";
import { tagsFor, tenantTag } from "#/lib/data/public/tags";

import { getBazaarShell } from "../../shell/load-shell";
import { BAZAAR_RENDERERS } from "../registry";

import { HOME_LOADING } from "./loading";

/**
 * How long the page waits for shapes nobody has cached yet before it goes ahead without them. A
 * shopper's page is a prerendered shell, which waits for all of its data anyway, so this only ever
 * bounds a render outside the cache whose API is slow.
 */
const PATIENCE_MS = 1000;

/**
 * The shapes of the published home's sections (`HOME_LOADING`), cached per shop and locale with
 * everything they are read from. Their own life is the `shop` profile whatever the lists inside are
 * capped to: a price window that ends in a minute must not make the whole page wait for its
 * placeholders, and a shape that is briefly a row out of date only sizes a placeholder.
 */
async function publishedShapes(tenant: string, locale: string): Promise<ZoneShapes> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(
        ...tagsFor(
            tenant,
            tenantTag(tenant, "tenant"),
            tenantTag(tenant, "design"),
            tenantTag(tenant, "catalog"),
            tenantTag(tenant, "categories"),
            tenantTag(tenant, "taxonomy"),
            tenantTag(tenant, "deals"),
            tenantTag(tenant, "collections"),
        ),
    );
    const [shell, design] = await Promise.all([getBazaarShell(), resolveDesign("bazaar")]);
    return zoneShapes({
        sections: zoneSections(design.document, "home", "main"),
        context: {
            page: "home",
            locale,
            refs: design.refs,
            edit: null,
            shell: { brand: shell.brand, tree: shell.tree, recsActive: shell.recsActive },
        },
        renderers: BAZAAR_RENDERERS,
        loading: HOME_LOADING,
    });
}

/**
 * What the home's placeholders are drawn from, or `null` when that is not known in time: a slow
 * read never holds the page back, its placeholders then use each section's usual size. A browser in
 * Draft Mode (the editor) reads no shopper cache.
 */
export async function homeShapes(tenant: string, locale: string): Promise<ZoneShapes | null> {
    if ((await draftMode()).isEnabled) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), PATIENCE_MS);
    });
    try {
        return await Promise.race([publishedShapes(tenant, locale).catch(() => null), late]);
    } finally {
        clearTimeout(timer);
    }
}
