import { setRequestLocale } from "next-intl/server";

import { draftClock } from "#/composer/runtime/clock";
import { resolveDesign } from "#/composer/runtime/resolve-design";
import { homeShapes } from "#/templates/bazaar/composer/home/home-shapes";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { HomeView } from "#/templates/bazaar/views/home";

/**
 * `/` (bazaar): the storefront home, rendered from the shop's Composer design (the editor's draft in
 * its canvas frame, else the published version, else the default composition = the classic home).
 * It reads no clock for shoppers: countdowns tick on the browser's clock.
 */
export default async function HomePage({ params }: { params: Promise<{ tenant: string; locale: string }> }) {
    const { tenant, locale } = await params;
    setRequestLocale(locale);
    const [shell, design, shapes] = await Promise.all([getBazaarShell(), resolveDesign("bazaar"), homeShapes(tenant, locale)]);
    return (
        <HomeView
            design={design}
            shapes={shapes}
            context={{
                page: "home",
                locale,
                now: draftClock(design.edit),
                refs: design.refs,
                edit: design.edit,
                shell: { brand: shell.brand, tree: shell.tree, recsActive: shell.recsActive },
            }}
        />
    );
}
