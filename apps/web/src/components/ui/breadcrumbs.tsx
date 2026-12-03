import { getLocale, getTranslations } from "next-intl/server";

import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

export interface Crumb {
    label: string;
    href?: string;
}

/** Breadcrumb trail (Home › … › current), with `aria-current` on the last crumb and BreadcrumbList JSON-LD. */
export async function Breadcrumbs({ items }: { items: Crumb[] }) {
    const [t, locale] = await Promise.all([getTranslations("common"), getLocale()]);
    const all: Crumb[] = [{ label: t("home"), href: routes.home.generate() }, ...items];
    const separator = locale === "fa" ? "‹" : "›";
    return (
        <nav aria-label="Breadcrumb" className="mb-5 text-sm">
            <ol className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                {all.map((crumb, index) => {
                    const last = index === all.length - 1;
                    return (
                        <li key={`${crumb.label}-${index}`} className="flex items-center gap-1.5">
                            {crumb.href && !last ? (
                                <Link href={crumb.href} className="hover:text-accent-ink">
                                    {crumb.label}
                                </Link>
                            ) : (
                                <span
                                    aria-current={last ? "page" : undefined}
                                    className={last ? "line-clamp-1 font-medium text-foreground" : ""}
                                >
                                    {crumb.label}
                                </span>
                            )}
                            {!last ? <span aria-hidden="true">{separator}</span> : null}
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}
