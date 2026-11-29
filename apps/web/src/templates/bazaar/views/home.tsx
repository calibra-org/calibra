import { Flame, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";

import type { CardProduct } from "#/lib/client/card-product";

import type { CategoryNode } from "../lib/category-tree";
import { DealsRail, ProductRail } from "../product/product-rail";
import { ChipLink } from "../ui/chip";
import { Container, Separator } from "../ui/layout";

/** The home page's data (loaded by the page in one `Promise.all`). */
export interface HomeData {
    tree: CategoryNode[];
    deals: CardProduct[];
    dealsEndAt: string | null;
    popular: CardProduct[];
    newest: CardProduct[];
    now: number;
}

/**
 * Foundation home: category chips, the deals band, best sellers and newest — composed from the
 * shared components so the shell and library are exercised end to end. The home builder replaces
 * this with the full page (hero, shortcuts, grid cards, ranked list, brands…).
 */
export function HomeView({ data }: { data: HomeData }) {
    const t = useTranslations("bazaar.home");
    return (
        <Container className="flex flex-col gap-6 py-4 lg:gap-10 lg:py-6">
            {data.tree.length > 0 ? (
                <nav
                    aria-label={t("categories")}
                    className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none lg:mx-0 lg:flex-wrap lg:px-0"
                >
                    {data.tree.map((node) => (
                        <ChipLink key={node.id} href={node.href}>
                            {node.name}
                        </ChipLink>
                    ))}
                </nav>
            ) : null}
            <DealsRail title={t("deals")} products={data.deals} endsAt={data.dealsEndAt} href="/deals" now={data.now} />
            <Separator variant="band" />
            <ProductRail
                title={t("bestSellers")}
                icon={Flame}
                products={data.popular}
                href="/products?sort=popularity"
                now={data.now}
                priority
            />
            <Separator variant="band" />
            <ProductRail title={t("newest")} icon={Sparkles} products={data.newest} href="/products?sort=newest" now={data.now} />
        </Container>
    );
}
