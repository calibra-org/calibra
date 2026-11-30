import { setRequestLocale } from "next-intl/server";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { HomeView } from "#/templates/bazaar/views/home";

/**
 * `/` (bazaar): the storefront home, rendered from the shop's Composer design (the editor's draft in
 * its canvas frame, else the published version, else the default composition = the classic home).
 */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    /** One clock reading per request: every countdown on the page renders the same server time. */
    // oxlint-disable-next-line react/purity -- a server component renders once per request; the countdowns need the server's time to render without a placeholder
    const now = Date.now();
    const [shell, design] = await Promise.all([getBazaarShell(), resolveDesign("bazaar")]);
    return (
        <HomeView
            design={design}
            context={{
                page: "home",
                locale,
                now,
                refs: design.refs,
                edit: design.edit,
                shell: { brand: shell.brand, tree: shell.tree },
            }}
        />
    );
}
