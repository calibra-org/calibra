import { getTranslations, setRequestLocale } from "next-intl/server";

import { StartLink } from "#/components/cta/start-link";
import { Container } from "#/components/layout/container";
import { Keyline } from "#/components/layout/keyline";
import { Section } from "#/components/layout/section";
import { TextLink } from "#/components/link/text-link";
import { anchorHref, anchors } from "#/lib/anchors";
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
 * P1 shell preview: the page chrome (header, footer, column, sections, keylines, buttons, type
 * scale) carrying real copy, so the tokens and both families can be reviewed in place. Each band is
 * replaced by its real section from P2 (hero) and P4–P5 (chapters, FAQ, final CTA and lead form);
 * the ids it carries (`#features`, `#payment-shipping`, `#faq`, `#start`) are the real anchors.
 */
export default async function HomePage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const hero = await getTranslations("hero");
    const build = await getTranslations("ch.build");
    const sell = await getTranslations("ch.sell");
    const manifesto = await getTranslations("manifesto");
    const faq = await getTranslations("faq");
    const final = await getTranslations("final");

    return (
        <main id={anchors.main}>
            <section
                aria-labelledby="hero-title"
                className="pt-[calc(var(--mk-header-h)+96px)] max-lg:pt-[calc(var(--mk-header-h)+72px)] max-md:pt-[calc(var(--mk-header-h)+40px)]"
            >
                <Container>
                    <h1 id="hero-title" className="max-w-[15em] font-display text-mk-display-1 text-foreground-heading">
                        {hero("title")}
                    </h1>
                    <p className="mt-6 max-w-[36rem] text-mk-lede text-muted-foreground">{hero("sub")}</p>
                    <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                        <StartLink from="hero" />
                        <TextLink href={anchorHref("features")} arrow>
                            {hero("link")}
                        </TextLink>
                        <p className="text-mk-small text-faint max-lg:basis-full">{hero("microLead")}</p>
                    </div>
                </Container>
            </section>

            <section aria-labelledby="manifesto-title" className="pt-40 pb-(--mk-section-y) max-lg:pt-28 max-md:pt-18">
                <Container>
                    <h2 id="manifesto-title" className="max-w-[22em] font-display text-mk-display-2 text-foreground-heading">
                        {manifesto("lead")} <span className="text-faint">{manifesto("rest")}</span>
                    </h2>
                </Container>
            </section>
            <Keyline />

            <Section id={anchors.features} aria-labelledby="build-title">
                <p className="text-mk-label text-faint">{build("eyebrow")}</p>
                <h2 id="build-title" className="mt-3 max-w-[16em] font-display text-mk-display-2 text-foreground-heading">
                    {build("title")}
                </h2>
                <p className="mt-6 max-w-[36rem] text-mk-lede text-muted-foreground">{build("description")}</p>
            </Section>
            <Keyline />

            <Section id={anchors.paymentShipping} aria-labelledby="sell-title">
                <p className="text-mk-label text-faint">{sell("eyebrow")}</p>
                <h2 id="sell-title" className="mt-3 max-w-[16em] font-display text-mk-display-2 text-foreground-heading">
                    {sell("title")}
                </h2>
                <p className="mt-6 max-w-[36rem] text-mk-lede text-muted-foreground">{sell("description")}</p>
            </Section>
            <Keyline />

            <Section id={anchors.faq} aria-labelledby="faq-title">
                <h2 id="faq-title" className="font-display text-mk-display-3 text-foreground-heading">
                    {faq("title")}
                </h2>
                <h3 className="mt-10 text-mk-title-sm text-foreground">{faq("enamad.q")}</h3>
                <p className="mt-3 max-w-[38rem] text-mk-body text-muted-foreground">{faq("enamad.a")}</p>
            </Section>

            <section id={anchors.start} aria-labelledby="final-title" className="my-56 text-center max-lg:my-40 max-md:my-24">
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
