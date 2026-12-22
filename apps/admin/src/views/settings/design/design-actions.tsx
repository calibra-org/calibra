"use client";

import { useTranslations } from "next-intl";

import { CustomizeShopForm } from "#/components/composer/customize-shop";
import { Button, buttonVariants } from "#/components/ui/button";
import { ExternalLink, Palette } from "#/icons";
import { useComposerStatus } from "#/lib/queries/composer";
import { storefrontHomeUrl } from "#/lib/shop/shop-info";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import { cn } from "#/lib/utils";

/**
 * The Shop design header's one primary: open the editor on the home page (a form POST to the launch
 * route, new tab). Off, with the outline look, while the template cannot be composed; the page then
 * says why and links the template picker.
 */
export function DesignPrimaryAction() {
    const t = useTranslations("Composer");
    const status = useComposerStatus();
    const composable = status.data?.composable ?? true;
    return (
        <CustomizeShopForm page="home" className="flex">
            <Button
                variant="primary"
                size="sm"
                type="submit"
                disabledReason={composable ? undefined : t("customizeUnavailable")}
                aria-describedby="design-opens-new-tab"
                data-testid="design-open-editor"
            >
                <Palette aria-hidden="true" />
                {t("customize")}
            </Button>
            <span id="design-opens-new-tab" className="sr-only">
                {t("design.opensInNewTab")}
            </span>
        </CustomizeShopForm>
    );
}

/** «مشاهدهٔ فروشگاه»: the live shop in a new tab (outline, beside the primary). Hidden without an origin. */
export function DesignViewShopAction() {
    const t = useTranslations("Composer.design");
    const shop = useShopInfo();
    const href = storefrontHomeUrl(shop?.storefrontUrl);
    if (href === null) return null;
    return (
        <a
            href={href}
            target="_blank"
            rel="noopener"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            data-testid="design-view-shop"
        >
            <ExternalLink aria-hidden="true" />
            {t("viewShop")}
            <span className="sr-only">{` (${t("opensInNewTab")})`}</span>
        </a>
    );
}
