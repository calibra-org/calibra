import { Newspaper } from "lucide-react";
import { useTranslations } from "next-intl";

import { routes } from "#/lib/routes";

import { ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";

/**
 * The blog before its first post: an icon empty state with a way back to the shop. `archive` is a
 * category or tag with no live post yet: it points back to the rest of the blog instead.
 */
export function EmptyBlog({ archive = false }: { archive?: boolean }) {
    const t = useTranslations("bazaar.blog");
    return (
        <EmptyState
            icon={Newspaper}
            title={archive ? t("archive.emptyTitle") : t("empty.title")}
            body={archive ? t("archive.emptyBody") : t("empty.body")}
            action={
                <ButtonLink href={archive ? routes.blog.generate() : routes.products.generate()} variant="outline">
                    {archive ? t("archive.emptyAction") : t("empty.action")}
                </ButtonLink>
            }
        />
    );
}
