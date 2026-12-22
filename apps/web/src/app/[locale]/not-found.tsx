import { SearchX } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { buttonClass } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/misc";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("errors");
    return { title: t("notFoundTitle"), robots: { index: false } };
}

/** 404 inside the shop shell (unknown route, product, category, or order). */
export default async function NotFound() {
    const [t, tc] = await Promise.all([getTranslations("errors"), getTranslations("common")]);
    return (
        <div className="py-10">
            <EmptyState
                icon={<SearchX aria-hidden="true" className="size-8" />}
                title={t("notFoundTitle")}
                body={t("notFoundBody")}
                action={
                    <Link href={routes.home.generate()} className={buttonClass()}>
                        {tc("home")}
                    </Link>
                }
            />
        </div>
    );
}
