"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useRef } from "react";

import { Button } from "#/components/ui/button";
import { Palette } from "#/icons";
import { getCsrfToken } from "#/lib/queries/api-client";
import { cn } from "#/lib/utils";

import { useCanDesign } from "./access";

/** The pages the editor can open on (the launch route and the API accept only these). */
export const DESIGN_PAGES = ["home", "product", "listing"] as const;
export type DesignPage = (typeof DESIGN_PAGES)[number];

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
    page?: DesignPage;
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

/** The top bar's "Customize shop" button (shown only to admins with the Design storefront permission). */
export function CustomizeShopButton() {
    const t = useTranslations("Composer");
    const canDesign = useCanDesign();
    if (!canDesign) return null;
    return (
        <CustomizeShopForm>
            <Button
                type="submit"
                variant="outline"
                size="sm"
                aria-label={t("customize")}
                title={t("customizeHint")}
                className={cn("gap-2 max-sm:px-2")}
                data-testid="topbar-customize-shop"
            >
                <Palette className="size-4" aria-hidden="true" />
                <span className="max-lg:hidden">{t("customize")}</span>
            </Button>
        </CustomizeShopForm>
    );
}
