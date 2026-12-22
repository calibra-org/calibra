import { getTranslations } from "next-intl/server";
import type { CSSProperties } from "react";

import { LogoSlot } from "#/components/brand/logo-slot";
import { NAV_ITEMS } from "#/components/header/nav-items";
import { Container } from "#/components/layout/container";
import { Keyline } from "#/components/layout/keyline";
import { enamad } from "#/content/legal";
import { supportChannels } from "#/content/support";
import { homeAnchorHref } from "#/lib/anchors";
import { routes } from "#/lib/routes";
import { dashboardOrigin, signupOpen } from "#/lib/site";

interface FooterLink {
    href: string;
    label: string;
    /** Left to right (a phone number, a handle), isolated with `<bdi>`. */
    ltr?: boolean;
    /** A «شروع رایگان» link (`data-ref`): the dialog island opens the form for it, or it goes to `/signup` once signup is open. */
    lead?: boolean;
}

const LINK =
    "rounded-sm text-mk-small text-muted-foreground mk-focus-ring transition-colors duration-(--mk-hover-out) ease-mk-hover mk-hover:text-foreground mk-hover:duration-(--mk-hover-in) motion-reduce:transition-none";

/**
 * The footer (PLAN §3.1 row 14, craft §2.11): the keyline on top (the page's seventh), then the logo
 * with the one line that carries the head term «فروشگاه‌ساز», the link columns, and the bottom row.
 *
 * Columns, each only with real targets (a footer link that goes nowhere is worse than none):
 * - «محصول»: the home page's sections (`/#features`, …), so they work from every page.
 * - «رایتی»: «تماس», «برند», «شروع رایگان» and «ورود». «درباره ما» waits for an about page.
 * - «حقوقی»: «قوانین و مقررات» and «حریم خصوصی» (drafts, `noindex`, until the owner's lawyer signs off).
 * - «پشتیبانی»: only the owner's real channels (`src/content/support.ts`); absent until then.
 *
 * The bottom row holds «© رایتی» and, once raayti.com is issued one, the 120×120 enamad seal
 * (`src/content/legal.ts`); its place is not drawn while it does not exist.
 *
 * The grid sizes its tracks from the columns that actually render (`--mk-footer-cols`): the brand
 * takes the slack and each link column is as wide as its longest link, so the last one sits flush at
 * the inline end, under the header CTA's edge. Under 768 the brand spans the row and the columns
 * pair up two by two.
 */
export async function Footer() {
    const t = await getTranslations("footer");
    const nav = await getTranslations("nav");
    const channels = supportChannels();

    const columns: { title: string; links: FooterLink[] }[] = [
        {
            title: t("product"),
            links: NAV_ITEMS.map((item) => ({ href: homeAnchorHref(item.anchor), label: nav(item.label) })),
        },
        {
            title: t("company"),
            links: [
                { href: routes.contact.generate(), label: t("contact") },
                { href: routes.brand.generate(), label: t("brand") },
                {
                    href: signupOpen ? routes.signup.generate(undefined, { ref: "footer" }) : homeAnchorHref("start"),
                    label: nav("start"),
                    lead: true,
                },
                { href: `${dashboardOrigin}/`, label: nav("login") },
            ],
        },
        {
            title: t("legal"),
            links: [
                { href: routes.terms.generate(), label: t("terms") },
                { href: routes.privacy.generate(), label: t("privacy") },
            ],
        },
    ];
    if (channels.length > 0) {
        columns.push({
            title: t("support"),
            links: channels.map((channel) => ({ href: channel.href, label: channel.display, ltr: true })),
        });
    }

    return (
        <footer>
            <Keyline />
            <Container
                style={{ "--mk-footer-cols": columns.length } as CSSProperties}
                className="grid grid-cols-2 gap-x-16 gap-y-12 pt-24 pb-16 max-lg:gap-x-10 max-lg:pt-18 max-md:gap-x-6 max-md:gap-y-10 max-md:pt-12 max-md:pb-10 md:grid-cols-[minmax(0,1fr)_repeat(var(--mk-footer-cols),max-content)]"
            >
                <div className="flex flex-col items-start gap-3 max-md:col-span-2">
                    <LogoSlot />
                    <p className="max-w-[22rem] text-balance text-mk-small text-muted-foreground">{t("line")}</p>
                </div>
                {columns.map((column) => (
                    <nav key={column.title} aria-label={column.title}>
                        <h2 className="text-mk-small font-semibold text-foreground-heading">{column.title}</h2>
                        <ul className="mt-4 flex flex-col gap-3">
                            {column.links.map((link) => (
                                <li key={link.href}>
                                    <a href={link.href} data-ref={link.lead ? "footer" : undefined} className={LINK}>
                                        {link.ltr ? <bdi dir="ltr">{link.label}</bdi> : link.label}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </nav>
                ))}
            </Container>
            <Container className="flex items-end justify-between gap-6 pb-10 text-mk-small text-faint">
                <p>{t("copyright")}</p>
                {enamad ? (
                    <a
                        href={enamad.href}
                        referrerPolicy="origin"
                        target="_blank"
                        rel="noopener"
                        className="block size-30 shrink-0"
                    >
                        {/* oxlint-disable-next-line nextjs/no-img-element -- the enamad seal must be the issuer's own image, served as is */}
                        <img src={enamad.imageSrc} alt={t("enamad")} width={120} height={120} />
                    </a>
                ) : null}
            </Container>
        </footer>
    );
}
