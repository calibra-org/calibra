import { getTranslations, setRequestLocale } from "next-intl/server";

import { Chapter } from "#/components/chapter/chapter";
import { FloatPlaceholder, ShotPlaceholder } from "#/components/chapter/shot-placeholder";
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

/**
 * The landing is prerendered whole at build time: any request-time read (cookies, headers,
 * `searchParams`, an uncached fetch) fails the build instead of quietly making `/` dynamic.
 */
export const ensureStatic = "navigation";

interface PageProps {
    params: Promise<{ locale: MarketingLocale }>;
}

/**
 * The landing, top to bottom in PLAN §3.1 order: hero, integrations, manifesto, the DM section and the
 * four chapters (their shots are neutral placeholders until P4b), then the FAQ and the final CTA
 * (P5 replaces both previews). Keylines per §3.3a: after the manifesto, between the DM section and
 * each chapter, and before the FAQ (the footer draws the seventh).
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
            <Chapter chapter="build" id={anchors.features} shot={<ShotPlaceholder />} />
            <Keyline />
            <Chapter chapter="sell" id={anchors.paymentShipping} shot={<ShotPlaceholder />} floating={<FloatPlaceholder />} />
            <Keyline />
            <Chapter chapter="ship" shot={<ShotPlaceholder />} />
            <Keyline />
            <Chapter chapter="know" shot={<ShotPlaceholder />} />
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
