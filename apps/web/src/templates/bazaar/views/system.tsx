import { Hammer, SearchX } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "#/lib/i18n/navigation";

import type { CategoryNode } from "../lib/category-tree";
import { ButtonLink } from "../ui/button";
import { ChipLink } from "../ui/chip";
import { EmptyState, Skeleton } from "../ui/feedback";
import { Container } from "../ui/layout";

/** The bazaar pages a builder still has to fill (keys under `bazaar.common.pages`). */
export type PlaceholderPage =
    | "products"
    | "search"
    | "category"
    | "product"
    | "review"
    | "deals"
    | "brands"
    | "cart"
    | "verifyEmail"
    | "unsubscribe"
    | "account"
    | "orders"
    | "order"
    | "orderReturn"
    | "invoice"
    | "returns"
    | "return"
    | "reviews"
    | "addresses"
    | "profile"
    | "downloads"
    | "lists"
    | "list"
    | "recentlyViewed"
    | "alerts"
    | "checkout"
    | "checkoutSuccess"
    | "checkoutFailed"
    | "login";

/**
 * Stand-in for a route a page builder has not implemented yet: keeps route parity (every public path
 * the default template serves answers here too) while the real view is built. Replace the page's
 * render with its view; delete this once no route uses it.
 */
export function PlaceholderView({ page }: { page: PlaceholderPage }) {
    const t = useTranslations("bazaar.common");
    return (
        <Container className="py-6">
            <EmptyState
                icon={Hammer}
                title={t(`pages.${page}`)}
                body={t("placeholderBody")}
                action={
                    <ButtonLink href="/" variant="outline">
                        {t("home")}
                    </ButtonLink>
                }
            />
        </Container>
    );
}

/**
 * The bazaar 404: an icon, the message, the way home, and the top categories as chips — never a dead
 * end. `tree` is optional (the root not-found renders without the shell's data).
 */
export function NotFoundView({ tree = [] }: { tree?: CategoryNode[] }) {
    const t = useTranslations("bazaar.common");
    return (
        <Container className="py-8">
            <EmptyState
                icon={SearchX}
                title={t("notFoundTitle")}
                body={t("notFoundBody")}
                action={
                    <>
                        <ButtonLink href="/">{t("home")}</ButtonLink>
                        <ButtonLink href="/products" variant="outline">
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
            <p className="sr-only">
                <Link href="/search">{t("search")}</Link>
            </p>
        </Container>
    );
}

/** The generic page skeleton (a title bar and a grid of card blocks) for route-level `loading.tsx`. */
export function PageSkeleton() {
    const t = useTranslations("bazaar.common");
    return (
        <Container className="py-4" as="section">
            <div role="status" aria-busy="true" className="flex flex-col gap-4">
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
            </div>
        </Container>
    );
}
