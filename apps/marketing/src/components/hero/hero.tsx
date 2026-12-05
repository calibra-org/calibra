import { getTranslations } from "next-intl/server";

import { StartLink } from "#/components/cta/start-link";
import { Container } from "#/components/layout/container";
import { TextLink } from "#/components/link/text-link";
import { HeroFrame } from "#/hero/hero-frame";
import { anchorHref } from "#/lib/anchors";
import { signupOpen } from "#/lib/site";

/**
 * The H1's two lines: the title breaks after its first «، » so the clause «ساخته‌شده برای بازار ایران.»
 * stays whole on its own line. A title without that comma renders as one line. The share card
 * (`og-preview`) breaks it the same way.
 */
export function titleLines(title: string): string[] {
    const cut = title.indexOf("، ");
    return cut === -1 ? [title] : [title.slice(0, cut + 2), title.slice(cut + 2)];
}

/**
 * The hero band (PLAN §3.1 row 1, §3.2): the H1 in two line spans (each with the blur bleed of
 * `.mk-hero-line`), the sub-copy, and the actions stacked under it at the inline start: «شروع رایگان»,
 * «ببینید چطور کار می‌کند» with its end arrow, and the phase line (`--faint`), which shares the
 * actions row from 1024 up and wraps under it below. Then the product shot.
 *
 * Rhythm (§3.3a): 96 / 72 / 40px under the fixed header, H1 → sub 24, sub → actions 32, actions →
 * frame 56 / 48 / 32. At 1440×900 this lands the frame's top above 600px, so the top bar, the page
 * header and the KPI row (where S1 and S3 play) are above the fold.
 *
 * Entrance (E0, `stage.css`): the two lines blur-rise at 80 / 180ms, the sub at 320ms and the actions
 * at 440ms, from first paint and in CSS, so nothing waits for hydration.
 *
 * The phase line follows `NEXT_PUBLIC_SIGNUP_OPEN`: the lead line until self-serve signup opens
 * (P9), then the trial line.
 */
export async function Hero() {
    const t = await getTranslations("hero");
    return (
        <section
            aria-labelledby="hero-title"
            className="mk-hero pt-[calc(var(--mk-header-h)+96px)] max-lg:pt-[calc(var(--mk-header-h)+72px)] max-md:pt-[calc(var(--mk-header-h)+40px)]"
        >
            <Container>
                <h1 id="hero-title" className="grid max-w-[15em] font-display text-mk-display-1 text-foreground-heading">
                    {titleLines(t("title")).map((line) => (
                        <span key={line} className="mk-hero-line">
                            {line}
                        </span>
                    ))}
                </h1>
                <p className="mk-hero-sub mt-6 max-w-[36rem] text-mk-lede text-muted-foreground">{t("sub")}</p>
                <div className="mk-hero-actions mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                    <StartLink from="hero" />
                    <TextLink href={anchorHref("features")} arrow>
                        {t("link")}
                    </TextLink>
                    <p className="text-balance text-mk-small text-faint max-lg:basis-full">
                        {signupOpen ? t("microTrial") : t("microLead")}
                    </p>
                </div>
                <HeroFrame />
            </Container>
        </section>
    );
}
