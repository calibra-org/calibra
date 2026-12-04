import { getTranslations } from "next-intl/server";

/**
 * The first focusable element on every page: «رفتن به محتوای اصلی», visually hidden until it takes
 * keyboard focus, then a pill at the top-start corner above the header (`not-sr-only` resets the
 * padding, so the pill's own padding is set under `focus:` too). It targets `main#main`.
 */
export async function SkipLink() {
    const t = await getTranslations("a11y");
    return (
        <a
            href="#main"
            className="sr-only z-(--z-toast) rounded-full bg-card text-mk-small text-foreground shadow-popover mk-focus-ring focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:px-4 focus:py-2"
        >
            {t("skipLink")}
        </a>
    );
}
