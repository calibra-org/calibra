import { Tag } from "lucide-react";
import { useTranslations } from "next-intl";

import type { StorefrontPost } from "#/lib/data";
import { routes } from "#/lib/routes";

import { ChipLink } from "../ui/chip";

/** A post's tags as chips, each a link to the tag's archive. */
export function PostTags({ tags }: { tags: StorefrontPost["tags"] }) {
    const t = useTranslations("bazaar.blog");
    if (tags.length === 0) return null;
    return (
        <section aria-label={t("tags")} className="flex flex-wrap items-center gap-2">
            <Tag aria-hidden="true" className="size-4 text-muted-foreground" />
            <ul className="flex flex-wrap gap-2">
                {tags.map((tag) => (
                    <li key={tag.id}>
                        <ChipLink href={routes.blogTag.generate({ id: tag.slug })}>{tag.name}</ChipLink>
                    </li>
                ))}
            </ul>
        </section>
    );
}
