import { getTranslations } from "next-intl/server";
import type { CSSProperties } from "react";

import { LogoSlot } from "#/components/brand/logo-slot";
import { NAV_ITEMS } from "#/components/header/nav-items";
import { Container } from "#/components/layout/container";
import { Keyline } from "#/components/layout/keyline";
import { anchorHref } from "#/lib/anchors";

/**
 * The footer (PLAN §3.1 row 14): the keyline on top (the page's seventh), then the logo with the one
 * line that carries the head term «فروشگاه‌ساز», the link columns, and «© رایتی».
 *
 * Columns render only with real targets. «محصول» links the page's own sections today; «رایتی»
 * (درباره ما، تماس) and «حقوقی» (قوانین و مقررات، حریم خصوصی) arrive with their pages in P5, and
 * «پشتیبانی» only with the owner's real channels (owner input #8): a footer link that goes nowhere
 * is worse than no link. The 120×120 enamad seal joins the bottom row once it is issued (#14).
 *
 * The grid sizes its tracks from the columns that actually render (`--mk-footer-cols`): the brand
 * takes the slack, each link column is as wide as its longest link, so the last one sits flush at
 * the inline-end (under the header CTA's edge) instead of a lone «محصول» in the second of four
 * equal tracks. The brand stack's `gap-3` puts the tagline on the first link row's line (logo 24 + 12 ≈
 * heading + `mt-4`).
 */
export async function Footer() {
    const t = await getTranslations("footer");
    const nav = await getTranslations("nav");

    const columns = [
        {
            title: t("product"),
            links: NAV_ITEMS.map((item) => ({ href: anchorHref(item.anchor), label: nav(item.label) })),
        },
    ];

    return (
        <footer>
            <Keyline />
            <Container
                style={{ "--mk-footer-cols": columns.length } as CSSProperties}
                className="grid gap-x-16 gap-y-12 pt-24 pb-16 max-lg:pt-18 max-md:pt-12 max-md:pb-10 md:grid-cols-[minmax(0,1fr)_repeat(var(--mk-footer-cols),max-content)]"
            >
                <div className="flex flex-col items-start gap-3">
                    <LogoSlot />
                    <p className="max-w-[22rem] text-mk-small text-muted-foreground">{t("line")}</p>
                </div>
                {columns.map((column) => (
                    <nav key={column.title} aria-label={column.title}>
                        <h2 className="text-mk-small font-semibold text-foreground-heading">{column.title}</h2>
                        <ul className="mt-4 flex flex-col gap-3">
                            {column.links.map((link) => (
                                <li key={link.href}>
                                    <a
                                        href={link.href}
                                        className="rounded-sm text-mk-small text-muted-foreground mk-focus-ring transition-colors duration-(--mk-hover-out) ease-mk-hover mk-hover:text-foreground mk-hover:duration-(--mk-hover-in) motion-reduce:transition-none"
                                    >
                                        {link.label}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </nav>
                ))}
            </Container>
            <Container className="flex items-center justify-between gap-4 pb-10 text-mk-small text-faint">
                <p>{t("copyright")}</p>
            </Container>
        </footer>
    );
}
