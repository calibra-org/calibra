import { Newspaper } from "lucide-react";
import { useTranslations } from "next-intl";

import { routes } from "#/lib/routes";

import { ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";

/** The blog before its first post: an icon empty state with a way back to the shop. */
export function EmptyBlog() {
    const t = useTranslations("bazaar.blog.empty");
    return (
        <EmptyState
            icon={Newspaper}
            title={t("title")}
            body={t("body")}
            action={
                <ButtonLink href={routes.products.generate()} variant="outline">
                    {t("action")}
                </ButtonLink>
            }
        />
    );
}
