import { useTranslations } from "next-intl";

import type { StorefrontPost } from "#/lib/data";
import { routes } from "#/lib/routes";

import { cn } from "../lib/cn";
import { ShopLink } from "../ui/link";
import { FOCUS_RING, PRESSABLE } from "../ui/styles";

/** A post's tags under the body: a quiet label, then muted chips (each a link to the tag's archive) with a faint «#». */
export function PostTags({ tags }: { tags: StorefrontPost["tags"] }) {
    const t = useTranslations("bazaar.blog");
    if (tags.length === 0) return null;
    return (
        <section aria-labelledby="post-tags" className="flex flex-col gap-3">
            <h2 id="post-tags" className="text-meta font-bold text-muted-foreground">
                {t("tags")}
            </h2>
            <ul className="flex flex-wrap gap-2">
                {tags.map((tag) => (
                    <li key={tag.id}>
                        <ShopLink
                            href={routes.blogTag.generate({ id: tag.slug })}
                            className={cn(
                                "inline-flex items-center rounded-pill bg-muted px-3 py-1 text-meta font-medium text-foreground transition-colors hover:bg-accent-soft hover:text-accent-ink",
                                PRESSABLE.control,
                                FOCUS_RING,
                            )}
                        >
                            <span aria-hidden="true" className="me-0.5 text-muted-foreground">
                                #
                            </span>
                            {tag.name}
                        </ShopLink>
                    </li>
                ))}
            </ul>
        </section>
    );
}
