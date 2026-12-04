import "server-only";
import { SITE_SCOPE } from "@raayti/composer";

import { Zone } from "#/composer/runtime/render-zone";
import { resolveDesign } from "#/composer/runtime/resolve-design";

import { Footer } from "../../shell/footer";
import type { ShellData } from "../../shell/load-shell";
import { BAZAAR_KIT } from "../kit";

import { FOOTER_RENDERERS } from "./sections";

/**
 * The footer of every bazaar page: the template's chrome around the design's site-wide `footer`
 * zone. It reads the design the page already resolved (`resolveDesign` is per request), so it adds
 * no request: shoppers get the PUBLISHED design from the cached loader (busted by a publish), the
 * editor's canvas frame the DRAFT. Every block is awaited (no streaming): the footer is at the end of
 * the page and has no data of its own to wait for.
 */
export async function SiteFooter({ shell, locale }: { shell: ShellData; locale: string }) {
    const design = await resolveDesign("bazaar");
    return (
        <Footer brand={shell.brand}>
            <Zone
                page={SITE_SCOPE}
                zone="footer"
                design={design}
                context={{
                    page: SITE_SCOPE,
                    locale,
                    refs: design.refs,
                    edit: design.edit,
                    shell: { brand: shell.brand, tree: shell.tree, recsActive: shell.recsActive },
                }}
                renderers={FOOTER_RENDERERS}
                kit={BAZAAR_KIT}
                eager={Number.POSITIVE_INFINITY}
            />
        </Footer>
    );
}
