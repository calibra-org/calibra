import { getTranslations } from "next-intl/server";

import { LogoSlot } from "#/components/brand/logo-slot";
import { StartLink } from "#/components/cta/start-link";
import { Container } from "#/components/layout/container";
import { homeAnchorHref } from "#/lib/anchors";
import { routes } from "#/lib/routes";
import { dashboardOrigin } from "#/lib/site";

import { MobileMenu } from "./mobile-menu";
import { NAV_ITEMS } from "./nav-items";

const NAV_LINK =
    "inline-flex h-8 items-center rounded-full px-3 text-mk-small text-muted-foreground mk-focus-ring transition-colors duration-(--mk-hover-out) ease-mk-hover mk-hover:bg-accent mk-hover:text-foreground mk-hover:duration-(--mk-hover-in) motion-reduce:transition-none";

/**
 * The fixed header (PLAN §3.1 row 0, §3.3b): 64px (56 under 768), always frosted with a static blur
 * and a hairline under it, as on Linear's homepage, so there is no scroll listener and no
 * transparent-to-solid swap. Logo, then the in-page nav, then «شروع رایگان» at the inline-end. Under
 * 768 the nav moves into a native `popover` sheet behind a 44px trigger; the CTA keeps its full label.
 * «ورود» (the dashboard) sits before the CTA from 768 up, and last in the sheet under it.
 *
 * Tab order: skip link, logo, nav, «ورود», CTA, menu trigger.
 */
export async function Header() {
    const t = await getTranslations("nav");
    const a11y = await getTranslations("a11y");
    const links = NAV_ITEMS.map((item) => ({ href: homeAnchorHref(item.anchor), label: t(item.label) }));

    const login = { href: `${dashboardOrigin}/`, label: t("login") };

    return (
        <header className="fixed inset-x-0 top-0 z-(--z-sticky) h-(--mk-header-h) mk-glass mk-hairline-b">
            <Container className="flex h-full items-center gap-6">
                <a href={routes.home.generate()} className="-mx-1.5 rounded-md px-1.5 py-1 mk-focus-ring">
                    <LogoSlot />
                </a>
                <nav aria-label={a11y("mainNav")} className="hidden md:block">
                    <ul className="flex items-center gap-1">
                        {links.map((link) => (
                            <li key={link.href}>
                                <a href={link.href} className={NAV_LINK}>
                                    {link.label}
                                </a>
                            </li>
                        ))}
                    </ul>
                </nav>
                <div className="ms-auto flex items-center gap-1">
                    <a href={login.href} className={`${NAV_LINK} me-1 max-md:hidden`}>
                        {login.label}
                    </a>
                    <StartLink from="header" size="sm" />
                    <MobileMenu label={t("menu")} navLabel={a11y("mainNav")} links={[...links, login]} />
                </div>
            </Container>
        </header>
    );
}
