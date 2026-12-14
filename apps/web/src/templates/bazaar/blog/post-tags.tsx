import { Tag } from "lucide-react";
import { useTranslations } from "next-intl";

import type { StorefrontPost } from "#/lib/data";

import { chipClasses } from "../ui/styles";

/** A post's tags as quiet chips (their archive pages come with the category and tag archives). */
export function PostTags({ tags }: { tags: StorefrontPost["tags"] }) {
    const t = useTranslations("bazaar.blog");
    if (tags.length === 0) return null;
    return (
        <section aria-label={t("tags")} className="flex flex-wrap items-center gap-2">
            <Tag aria-hidden="true" className="size-4 text-muted-foreground" />
            <ul className="flex flex-wrap gap-2">
                {tags.map((tag) => (
                    <li key={tag.id} className={chipClasses({ className: "cursor-default" })}>
                        {tag.name}
                    </li>
                ))}
            </ul>
        </section>
    );
}
