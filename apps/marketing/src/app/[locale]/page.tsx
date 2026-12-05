import { getTranslations, setRequestLocale } from "next-intl/server";

import { Chapter } from "#/components/chapter/chapter";
import { CraftBand } from "#/components/craft/craft-band";
import { StartLink } from "#/components/cta/start-link";
import { DmSection } from "#/components/dm/dm-section";
import { Hero } from "#/components/hero/hero";
import { Container } from "#/components/layout/container";
import { Keyline } from "#/components/layout/keyline";
import { Section } from "#/components/layout/section";
import { Manifesto } from "#/components/manifesto/manifesto";
import { Rails } from "#/components/rails/rails";
import { anchors } from "#/lib/anchors";
import type { MarketingLocale } from "#/lib/i18n/routing";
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

interface PageProps {
    params: Promise<{ locale: MarketingLocale }>;
}

/**
 * The landing, top to bottom in PLAN §3.1 order: hero, integrations, manifesto, the DM section, the
 * four chapters and the craft band, then the FAQ and the final CTA (P5 replaces both previews).
 * Keylines per §3.3a: after the manifesto, between the DM section and each chapter, and before the
 * FAQ (the footer draws the seventh); none between chapter 4 and the craft band.
 */
export default async function HomePage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const faq = await getTranslations("faq");
    const final = await getTranslations("final");

    return (
        <main id={anchors.main}>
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
            <Chapter chapter="know" shot={<MapShot />} heights={{ lg: 620, md: 560, sm: 460 }} beats={MAP_BEATS} />
            <CraftBand />
            <Keyline />

            <Section id={anchors.faq} aria-labelledby="faq-title" className="mk-deferred [--mk-cis:480px]">
                <h2 id="faq-title" className="font-display text-mk-display-3 text-foreground-heading">
                    {faq("title")}
                </h2>
                <h3 className="mt-10 text-mk-title-sm text-foreground">{faq("enamad.q")}</h3>
                <p className="mt-3 max-w-[38rem] text-mk-body text-muted-foreground">{faq("enamad.a")}</p>
            </Section>

            <section
                id={anchors.start}
                aria-labelledby="final-title"
                className="mk-deferred my-56 text-center max-lg:my-40 max-md:my-24 [--mk-cis:400px]"
            >
                <Container className="flex flex-col items-center">
                    <h2 id="final-title" className="font-display text-mk-display-1 text-foreground-heading">
                        {final("title")}
                    </h2>
                    <p className="mt-5 max-w-[36rem] text-mk-lede text-muted-foreground">{final("subLead")}</p>
                    <div className="mt-8">
                        <StartLink from="final" />
                    </div>
                </Container>
            </section>
        </main>
    );
}
