import { SHOP_IS_MULTILINGUAL } from "@raayti/composer/locales";
import { useTranslations } from "next-intl";
import { type ReactNode, Suspense } from "react";

import { Container } from "../ui/layout";

import { BrandMark, type ShopBrand } from "./brand";
import { BackToTop } from "./footer-parts";
import { LocaleSwitch } from "./locale-switch";

export { TrustBadges } from "./trust-badges";

/**
 * The bazaar footer's chrome: the shop mark with "back to top" above, the copyright line and the
 * language switch below. Between them, `children` is the shop's own footer: the site-wide Composer
 * zone (contact, promises, link columns, social, about, trust seals), rendered on every page and
 * edited once in the Composer. The zone is a wrapping flex row, so blocks pair up side by side on
 * desktop (link columns beside social, about beside the seals) and stack on phones, and the
 * editor can still reorder them with CSS `order`.
 */
export function Footer({ brand, children }: { brand: ShopBrand; children: ReactNode }) {
    const t = useTranslations("bazaar.shell.footer");
    return (
        <footer data-shell="footer" className="mt-10 border-t border-divider bg-surface pb-bottom-nav lg:pb-0">
            <Container className="flex flex-col gap-6 pt-6 pb-4 lg:gap-8 lg:pt-8">
                <div className="flex items-center justify-between gap-4">
                    <BrandMark brand={brand} />
                    <BackToTop />
                </div>
                <div data-footer-zone="" className="flex flex-wrap items-start gap-x-10 gap-y-8 lg:gap-y-10">
                    {children}
                </div>
            </Container>
            <Container>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider py-3">
                    <p className="text-caption text-muted-foreground">{t("rights", { name: brand.name })}</p>
                    {SHOP_IS_MULTILINGUAL ? (
                        <Suspense fallback={null}>
                            <LocaleSwitch />
                        </Suspense>
                    ) : null}
                </div>
            </Container>
        </footer>
    );
}
