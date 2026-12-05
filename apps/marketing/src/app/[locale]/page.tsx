import { jsonLdText } from "@raayti/shared/json-ld";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Chapter } from "#/components/chapter/chapter";
import { Continuity } from "#/components/continuity/continuity";
import { CraftBand } from "#/components/craft/craft-band";
import { DmSection } from "#/components/dm/dm-section";
import { Faq } from "#/components/faq/faq";
import { FinalCta } from "#/components/final-cta/final-cta";
import { Hero } from "#/components/hero/hero";
import { Keyline } from "#/components/layout/keyline";
import { Manifesto } from "#/components/manifesto/manifesto";
import { Rails } from "#/components/rails/rails";
import { Support } from "#/components/support/support";
import { anchors } from "#/lib/anchors";
import type { MarketingLocale } from "#/lib/i18n/routing";
import { canonical } from "#/lib/metadata";
import { routes } from "#/lib/routes";
import { siteUrl } from "#/lib/site";
import { siteGraph } from "#/lib/structured-data";
import { COMPOSER_BEATS, COMPOSER_FLIP_STEP } from "#/mocks/composer/beats";
import { ComposerShot } from "#/mocks/composer/composer-shot";
import { ThemeCard } from "#/mocks/composer/theme-card";
import { MAP_BEATS } from "#/mocks/map/beats";
import { MapShot } from "#/mocks/map/map-shot";
import { ORDERS_BEATS } from "#/mocks/orders/beats";
import { OrdersShot } from "#/mocks/orders/orders-shot";
import { RefundDialog } from "#/mocks/orders/refund-dialog";
import { SHIPPING_BEATS } from "#/mocks/shipping/beats";
import { ShippingShot } from "#/mocks/shipping/shipping-shot";
import { SlotCard } from "#/mocks/shipping/slot-card";

/**
 * The landing is prerendered whole at build time: any request-time read (cookies, headers,
 * `searchParams`, an uncached fetch) fails the build instead of quietly making `/` dynamic.
 */
export const ensureStatic = "navigation";

/** The landing is the site's canonical root; title, description and card come from the layout. */
export const metadata: Metadata = canonical(routes.home.generate());

interface PageProps {
    params: Promise<{ locale: MarketingLocale }>;
}

/**
 * The landing, top to bottom in PLAN §3.1 order: hero, integrations, manifesto, the DM section, the
 * four chapters and the craft band, continuity, support (owner-gated: renders nothing until the
 * owner's channels exist), the FAQ and the final CTA with the inline lead form at `#start`.
 * The site's structured data (`Organization`, `WebSite`, `SoftwareApplication`) opens `main`.
 * Keylines per §3.3a: after the manifesto, between the DM section and each chapter, and before
 * support / the FAQ (the footer draws the seventh); none between chapter 4 and the craft band.
 */
export default async function HomePage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const brand = await getTranslations("brand");
    const graph = siteGraph({ base: siteUrl, name: brand("name") });

    return (
        <main id={anchors.main}>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(graph) }} />
            <Hero />
            <Rails />
            <Manifesto />
            <Keyline />
            <DmSection />
            <Keyline />
            <Chapter
                chapter="build"
                id={anchors.features}
                shot={<ComposerShot />}
                floating={<ThemeCard />}
                clearTop={56}
                heights={{ lg: 672, sm: 432 }}
                beats={COMPOSER_BEATS}
                flipOn={COMPOSER_FLIP_STEP}
            />
            <Keyline />
            <Chapter
                chapter="sell"
                id={anchors.paymentShipping}
                shot={<OrdersShot />}
                floating={<RefundDialog />}
                clearTop={76}
                heights={{ lg: 620, sm: 300 }}
                beats={ORDERS_BEATS}
            />
            <Keyline />
            <Chapter
                chapter="ship"
                shot={<ShippingShot />}
                floating={<SlotCard />}
                mobileFocus="float"
                clearTop={60}
                heights={{ lg: 620, sm: 392 }}
                beats={SHIPPING_BEATS}
            />
            <Keyline />
            <Chapter chapter="know" shot={<MapShot />} heights={{ lg: 700, md: 620, sm: 460 }} beats={MAP_BEATS} />
            <CraftBand />
            <Continuity />
            <Keyline />

            <Support />
            <Faq />
            <FinalCta />
        </main>
    );
}
