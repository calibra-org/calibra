import { SearchX } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { routes } from "#/lib/routes";
import { ShopLink } from "#/templates/bazaar/ui/link";

import type { CategoryNode } from "../lib/category-tree";
import { ButtonLink } from "../ui/button";
import { ChipLink } from "../ui/chip";
import { EmptyState } from "../ui/feedback";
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
