import { type LogoAsset, logoUrl, providerBrands } from "@raayti/shared/provider-logos";
import { getTranslations } from "next-intl/server";
import type { CSSProperties } from "react";

import { Container } from "#/components/layout/container";
import { plainTags, richTags } from "#/lib/i18n/rich";

import { RAIL_GROUPS, type RailLogo } from "./rail-logos";

/** The marks' height: 28px at 1440, 24px under 768 (PLAN §3.1 row 2). The attributes reserve the 28px box. */
const BASE_HEIGHT = 28;

/**
 * The integrations strip (PLAN §3.1 row 2, craft §2.3, trust §2): the Iranian services Raayti works
 * with today, in place of the customer logo wall a new product cannot have. A small caption, then
 * three labelled groups (پرداخت · ارسال · پیامک) of official SVG logos in full colour (recognition
 * beats monochrome, and a phone has no hover to reveal colour). One row at 1440, separated by
 * hairlines; from 1023 down each group is its own centred row, and under 768 each group's logos sit
 * in a two-column grid so four marks make an even 2×2 block rather than a 3 + 1 wrap. No marquee, no motion, no
 * hover: the logos are not links.
 *
 * Logos are lazy, same-origin files from the shared registry, each with its box reserved (no shift)
 * and its Persian name as `alt`. An emblem shows that name beside it (hidden from assistive
 * technology, which already reads the `alt`); a wordmark stands alone.
 */
export async function Rails() {
    const t = await getTranslations("rails");
    return (
        <section aria-labelledby="rails-title" className="mk-deferred pt-28 max-lg:pt-20 max-md:pt-14 [--mk-cis:200px]">
            <Container>
                <h2 id="rails-title" className="text-center text-mk-small text-faint">
                    {t("caption")}
                </h2>
                <ul className="mt-6 flex items-start justify-center max-lg:flex-col max-lg:items-center max-lg:gap-7">
                    {RAIL_GROUPS.map((group) => (
                        <li
                            key={group.key}
                            className="flex flex-col items-center gap-3 px-10 lg:[&+&]:border-s lg:[&+&]:border-border max-xl:px-8"
                        >
                            <span id={`rails-${group.key}`} className="text-mk-caption text-faint">
                                {t(group.key)}
                            </span>
                            <ul
                                aria-labelledby={`rails-${group.key}`}
                                className="grid grid-cols-2 justify-items-center gap-x-8 gap-y-4 md:flex md:flex-wrap md:items-center md:justify-center"
                            >
                                {group.logos.map((logo) => (
                                    <li key={logo.code} className="flex h-7 items-center gap-2 max-md:h-6">
                                        <RailLogoImage logo={logo} alt={t.markup(`logos.${logo.code}`, plainTags)} />
                                        {logo.kind === "mark" ? (
                                            <span
                                                aria-hidden="true"
                                                className="text-mk-small font-semibold text-muted-foreground"
                                            >
                                                {t.rich(`logos.${logo.code}`, richTags)}
                                            </span>
                                        ) : null}
                                    </li>
                                ))}
                            </ul>
                        </li>
                    ))}
                </ul>
            </Container>
        </section>
    );
}

/** One logo: the registry's bundled SVG, lazy, its box reserved from the viewBox ratio. */
function RailLogoImage({ logo, alt }: { logo: RailLogo; alt: string }) {
    const asset = providerBrands[logo.code]?.logo as LogoAsset;
    const scale = logo.scale ?? 1;
    const height = Math.round(BASE_HEIGHT * scale);
    return (
        // oxlint-disable-next-line nextjs/no-img-element -- a bundled same-origin SVG at a fixed height; next/image's loader and srcset do nothing for a vector
        <img
            src={logoUrl(asset)}
            alt={alt}
            width={Math.round(height * logo.ratio)}
            height={height}
            loading="lazy"
            decoding="async"
            draggable={false}
            style={{ "--s": scale } as CSSProperties}
            className="h-[calc(28px*var(--s))] w-auto shrink-0 select-none max-md:h-[calc(24px*var(--s))]"
        />
    );
}
