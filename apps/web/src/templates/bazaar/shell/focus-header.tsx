import { ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";

import { Container } from "../ui/layout";

import { BrandLink, type ShopBrand } from "./brand";
import { BackButton } from "./header-parts";

/**
 * The minimal header of focused flows (checkout, sign-in): back, the shop mark in the middle, and a
 * quiet "secure" note — no search, menus or bottom nav to pull the shopper away.
 */
export function FocusHeader({ brand }: { brand: ShopBrand }) {
    const t = useTranslations("bazaar.shell");
    return (
        <header className="sticky top-0 z-header border-b border-divider bg-surface pt-[env(safe-area-inset-top,0px)]">
            <Container className="grid h-14 grid-cols-[1fr_auto_1fr] items-center lg:h-16">
                <div className="flex justify-start">
                    <BackButton />
                </div>
                <BrandLink brand={brand} size="sm" />
                <div className="flex items-center justify-end gap-1.5 text-caption text-muted-foreground">
                    <ShieldCheck aria-hidden="true" className="size-4 text-success" />
                    <span className="hidden sm:inline">{t("secure")}</span>
                </div>
            </Container>
        </header>
    );
}
