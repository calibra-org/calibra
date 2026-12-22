import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getLocale } from "next-intl/server";

import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { tabMetadataFor } from "#/lib/tab/metadata";

export async function generateMetadata(): Promise<Metadata> {
    return tabMetadataFor(await getLocale(), "notFound");
}

/**
 * A page inside a shop the person is a member of, but cannot open: a record that does not exist, or
 * a page their role does not reach (`requireCapability`, `docs/multi-workspace.md` §4.1). It renders
 * inside the shop's chrome, so it never claims the whole shop is unavailable (that is
 * `[shop]/not-found.tsx`, for a membership the layout refused). A gated page reads exactly like a
 * missing one, so the URL does not confirm what a higher role would see.
 */
export default function ShopPageNotFound() {
    const t = useTranslations("NotFound");
    return (
        <section
            className="mx-auto flex max-w-md flex-col items-center gap-4 py-24 text-center"
            data-testid="shop-page-not-found"
        >
            <p className="font-bold text-5xl text-muted-foreground tracking-tight">{t("code")}</p>
            <h1 className="font-semibold text-heading">{t("title")}</h1>
            <p className="text-body text-muted-foreground">{t("description")}</p>
            <Link
                href={routes.dashboard.generate()}
                className="rounded-md border border-border px-4 py-2 text-ui transition hover:bg-accent"
            >
                {t("back")}
            </Link>
        </section>
    );
}
