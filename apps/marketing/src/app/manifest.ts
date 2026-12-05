import type { MetadataRoute } from "next";
import { getTranslations } from "next-intl/server";

import { routing } from "#/lib/i18n/routing";
import { routes } from "#/lib/routes";

/** The canvas colour (`--gray-1`), the same as `viewport.themeColor` in the layout. */
const CANVAS = "#FAFAFB";

/**
 * `/manifest.webmanifest` (PLAN P6.2): Persian, right to left, light. `display: "browser"`: this is a
 * website, not an app to install. Icons: the logo slot's tile as SVG for any size and the 512 px
 * maskable PNG (`scripts/render-icons.mjs`), both replaced when the owner's logo lands.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
    const brand = await getTranslations({ locale: routing.defaultLocale, namespace: "brand" });
    const meta = await getTranslations({ locale: routing.defaultLocale, namespace: "meta" });
    return {
        name: brand("name"),
        short_name: brand("name"),
        description: meta("description"),
        lang: "fa",
        dir: "rtl",
        start_url: routes.home.generate(),
        display: "browser",
        background_color: CANVAS,
        theme_color: CANVAS,
        icons: [
            { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
            { src: "/brand/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
    };
}
