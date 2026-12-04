import { SearchX } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { routes } from "#/lib/routes";
import { ShopLink } from "#/templates/bazaar/ui/link";

import type { CategoryNode } from "../lib/category-tree";
import { ButtonLink } from "../ui/button";
import { ChipLink } from "../ui/chip";
import { EmptyState, Skeleton } from "../ui/feedback";
import { Container } from "../ui/layout";

/**
 * The bazaar 404: an icon, the message, the way home, and the top categories as chips — never a dead
 * end. `tree` is optional (the root not-found renders without the shell's data).
 */
export function NotFoundView({ tree = [], after }: { tree?: CategoryNode[]; after?: ReactNode }) {
    const t = useTranslations("bazaar.common");
    return (
        <Container className="py-8">
            <EmptyState
                icon={SearchX}
                titleAs="h1"
                title={t("notFoundTitle")}
                body={t("notFoundBody")}
                action={
                    <>
                        <ButtonLink href={routes.home.generate()}>{t("home")}</ButtonLink>
                        <ButtonLink href={routes.products.generate()} variant="outline">
                            {t("browseProducts")}
                        </ButtonLink>
                    </>
                }
            />
            {tree.length > 0 ? (
                <nav aria-label={t("browseCategories")} className="mx-auto flex max-w-2xl flex-wrap justify-center gap-2">
                    {tree.slice(0, 10).map((node) => (
                        <ChipLink key={node.id} href={node.href}>
                            {node.name}
                        </ChipLink>
                    ))}
                </nav>
            ) : null}
            {after ? <div className="mt-8">{after}</div> : null}
            <p className="sr-only">
                <ShopLink href={routes.search.generate()}>{t("search")}</ShopLink>
            </p>
        </Container>
    );
}

/** The generic page skeleton (a title bar and a grid of card blocks) for route-level `loading.tsx`. */
export function PageSkeleton() {
    const t = useTranslations("bazaar.common");
    return (
        <Container className="py-4" as="section">
            <output aria-busy="true" className="flex flex-col gap-4">
                <span className="sr-only">{t("loading")}</span>
                <Skeleton shape="line" className="h-4 w-40" />
                <Skeleton className="aspect-[2/1] w-full rounded-banner lg:aspect-[3.6/1]" />
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
                    {Array.from({ length: 10 }, (_, i) => (
                        <div key={i} className="flex flex-col gap-2">
                            <Skeleton className="aspect-square w-full" />
                            <Skeleton shape="line" className="w-5/6" />
                            <Skeleton shape="line" className="w-1/2" />
                        </div>
                    ))}
                </div>
            </output>
        </Container>
    );
}
