"use client";

import { Search, SearchX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useDeferredValue, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import type { BrandGroup } from "../lib/brands";
import { BrandTile } from "../product/brand-tile";
import { EmptyState } from "../ui/feedback";
import { Input } from "../ui/field";
import { FOCUS_RING, chipClasses } from "../ui/styles";

/** Section anchor id of a letter (letters are not valid id characters everywhere). */
function anchor(index: number): string {
    return `brands-${index}`;
}

/**
 * The brands directory: a name filter, a letter index (sticky under the header, scrolls sideways on
 * phones) that jumps to each section, and the letter sections as tile grids. Filtering hides empty
 * sections; nothing is fetched, the full list comes from the server.
 */
export function BrandDirectory({ groups }: { groups: BrandGroup[] }) {
    const t = useTranslations("bazaar.catalog");
    const th = useTranslations("bazaar.home");
    const [query, setQuery] = useState("");
    const needle = useDeferredValue(query).trim().toLocaleLowerCase();
    const shown = groups
        .map((group, index) => ({
            ...group,
            index,
            brands: needle ? group.brands.filter((brand) => brand.name.toLocaleLowerCase().includes(needle)) : group.brands,
        }))
        .filter((group) => group.brands.length > 0);

    return (
        <div className="flex flex-col gap-4">
            <div className="sticky top-(--sticky-top) z-sticky-bar -mx-4 flex flex-col gap-3 border-b border-divider bg-background px-4 py-3 lg:mx-0 lg:rounded-tile lg:border lg:px-4">
                <label className="relative block">
                    <span className="sr-only">{t("brandSearch")}</span>
                    <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute start-3 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t("brandSearch")}
                        className="ps-10"
                    />
                </label>
                {groups.length > 1 ? (
                    <nav aria-label={t("brandsIndex")} className="-mx-4 overflow-x-auto px-4 scrollbar-none lg:mx-0 lg:px-0">
                        <ul className="flex gap-1.5 lg:flex-wrap">
                            {groups.map((group, index) => (
                                <li key={group.letter}>
                                    <a
                                        href={`#${anchor(index)}`}
                                        className={chipClasses({
                                            active: false,
                                            className: cn("h-8 min-w-8 justify-center px-2 text-body-sm font-bold", FOCUS_RING),
                                        })}
                                    >
                                        {group.letter}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </nav>
                ) : null}
            </div>

            {shown.length === 0 ? (
                <EmptyState icon={SearchX} title={t("brandsNoMatch")} />
            ) : (
                shown.map((group) => (
                    <section
                        key={group.letter}
                        id={anchor(group.index)}
                        aria-labelledby={`${anchor(group.index)}-title`}
                        className="scroll-mt-[calc(var(--sticky-top)+8.5rem)]"
                    >
                        <h2 id={`${anchor(group.index)}-title`} className="mb-2 text-title-sm font-black text-foreground">
                            {group.letter}
                        </h2>
                        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
                            {group.brands.map((brand) => (
                                <li key={brand.id}>
                                    <BrandTile
                                        brand={brand}
                                        cta={th("brandCta")}
                                        label={th("brandProducts", { brand: brand.name })}
                                    />
                                </li>
                            ))}
                        </ul>
                    </section>
                ))
            )}
        </div>
    );
}
