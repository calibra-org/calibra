"use client";

import { FIXED_DESIGN_PAGES } from "@calibra/shared/composer-target";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useRef } from "react";

import { Button, buttonVariants } from "#/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { Palette, Store } from "#/icons";
import { getCsrfToken } from "#/lib/queries/api-client";
import { storefrontHomeUrl } from "#/lib/shop/shop-info";
import { cn } from "#/lib/utils";

/** The fixed pages the editor can open on; a content page opens as `page:<id>` (`parseDesignTarget`). */
export const DESIGN_PAGES = FIXED_DESIGN_PAGES;
export type DesignPage = (typeof DESIGN_PAGES)[number];

/** What the editor opens on: a fixed page or a content page (`page:12`). */
export type ComposerTarget = DesignPage | `page:${number}`;

/**
 * "Customize shop": a plain form POST to the admin's launch route (`/api/composer/launch`) in a new
 * tab. The route reads the admin session server-side, mints the one-time 60-second handoff token
 * with the API and answers a self-submitting form that POSTs it to the shop's `/__editor/start`
 * (with the admin's `locale`, so the editor opens in the admin's language); the admin bearer token
 * never leaves the admin server. The double-submit CSRF value is read from the `admin_csrf` cookie at
 * submit time (the route compares it with the cookie, and checks the `Origin`).
 */
export function CustomizeShopForm({
    page = "home",
    className,
    children,
}: {
    page?: ComposerTarget;
    className?: string;
    children: ReactNode;
}) {
    const csrf = useRef<HTMLInputElement>(null);
    const locale = useLocale();
    return (
        <form
            method="post"
            action="/api/composer/launch"
            target="_blank"
            className={className}
            data-testid="customize-shop-form"
            onSubmit={() => {
                if (csrf.current) csrf.current.value = getCsrfToken() ?? "";
            }}
        >
            <input ref={csrf} type="hidden" name="csrf" defaultValue="" />
            <input type="hidden" name="page" value={page} />
            <input type="hidden" name="locale" value={locale} />
            {children}
        </form>
    );
}

/**
 * Label + icon below `lg`, icon-only square above it: both storefront actions share this so they
 * collapse together and keep the top bar's one control height.
 */
const STOREFRONT_ACTION_CLASS = "h-9 gap-2 px-3 has-[>svg]:px-3 max-lg:w-9 max-lg:px-0 max-lg:has-[>svg]:px-0";

/**
 * The top bar's "Customize shop" button, the primary storefront action (every admin account is an
 * owner, so it always shows). Icon-only below `lg`, with the label as its tooltip.
 */
export function CustomizeShopButton() {
    const t = useTranslations("Composer");
    return (
        <CustomizeShopForm className="flex">
            <Tooltip>
                <TooltipTrigger
                    render={
                        <Button
                            type="submit"
                            variant="default"
                            aria-label={t("customize")}
                            className={STOREFRONT_ACTION_CLASS}
                            data-testid="topbar-customize-shop"
                        >
                            <Palette className="size-4" aria-hidden="true" />
                            <span className="max-lg:hidden">{t("customize")}</span>
                        </Button>
                    }
                />
                <TooltipContent>{t("customizeHint")}</TooltipContent>
            </Tooltip>
        </CustomizeShopForm>
    );
}

/**
 * "View shop": the live storefront in a new tab. `storefrontUrl` is the origin the API resolved
 * (the shop's live custom domain, else its platform subdomain); nothing renders without one, so the
 * link can never point at a guessed or hardcoded host.
 */
export function ViewShopButton({ storefrontUrl, className }: { storefrontUrl: string | null | undefined; className?: string }) {
    const t = useTranslations("Topbar");
    const href = storefrontHomeUrl(storefrontUrl);
    if (href === null) return null;
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <a
                        href={href}
                        target="_blank"
                        rel="noopener"
                        aria-label={t("viewShopLabel")}
                        data-testid="topbar-view-shop"
                        className={cn(buttonVariants({ variant: "ghost" }), STOREFRONT_ACTION_CLASS, className)}
                    >
                        <Store className="size-4" aria-hidden="true" />
                        <span className="max-lg:hidden">{t("viewShop")}</span>
                    </a>
                }
            />
            <TooltipContent>{t("viewShopHint")}</TooltipContent>
        </Tooltip>
    );
}
