import { Zone } from "#/composer/runtime/render-zone";
import type { ResolvedDesign } from "#/composer/runtime/types";

import type { HomeContext } from "../composer/home/context";
import { BAZAAR_KIT } from "../composer/kit";
import { BAZAAR_RENDERERS } from "../composer/registry";

/**
 * How many leading home sections are awaited before the first HTML is sent: the hero, the promo
 * strip, the shortcuts, the deals band and the promo tiles (the hand-written home's above-the-fold
 * part). Every later section streams behind its own skeleton.
 */
const HOME_EAGER_SECTIONS = 5;

/**
 * The bazaar home, rendered from its Composer composition (the `main` zone). With no design
 * published, the composition is the template's default, which is exactly the hand-written order:
 * hero → promo strip → shortcuts → deals → promo tiles → offer grids → upper banner pair → shop by
 * category → best sellers → category rails → lower banner pair → collections / featured picks → top
 * rated → brands → newest → recently viewed → trust strip.
 *
 * The sections sit on `shop-grid` rather than inside a `Container`: the same inner width and
 * gutters, plus a full-width track a section with `width: full` (the hero, an image banner) spans
 * edge to edge.
 */
export function HomeView({ design, context }: { design: ResolvedDesign; context: HomeContext }) {
    return (
        <div className="shop-grid gap-y-5 pb-3 lg:gap-y-8 lg:pb-6">
            <h1 className="sr-only">{context.shell.brand.name}</h1>
            <Zone
                page="home"
                zone="main"
                design={design}
                context={context}
                renderers={BAZAAR_RENDERERS}
                kit={BAZAAR_KIT}
                eager={HOME_EAGER_SECTIONS}
            />
        </div>
    );
}
