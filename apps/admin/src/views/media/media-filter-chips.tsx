"use client";

import { useLocale, useTranslations } from "next-intl";

import { formatValueOnly } from "#/components/ui/date-picker";
import type { DateFilterValue } from "#/components/ui/date-picker/types";
import { X } from "#/icons";

import { type MediaOverview, type MediaScope, presetOf } from "./library-model";
import type { MediaTypeFilter } from "./types";

interface MediaFilterChipsProps {
    scope: MediaScope;
    type: MediaTypeFilter;
    date: DateFilterValue | null;
    search: string;
    overview: MediaOverview | undefined;
    onClearScope: () => void;
    onClearType: () => void;
    onClearDate: () => void;
    onClearSearch: () => void;
    onClearAll: () => void;
}

/**
 * The active filters as removable chips under the toolbar («پوشه: بنرها ×», «۷ روز اخیر ×», …) and
 * «پاک کردن فیلترها». Renders nothing when the library is unfiltered, so the default view keeps
 * its height.
 */
export function MediaFilterChips({
    scope,
    type,
    date,
    search,
    overview,
    onClearScope,
    onClearType,
    onClearDate,
    onClearSearch,
    onClearAll,
}: MediaFilterChipsProps) {
    const t = useTranslations("Media.library");
    const tTypes = useTranslations("Media.mediaTypes");
    const locale = useLocale() as "fa" | "en";
    const chips: Array<{ key: string; label: string; onClear: () => void }> = [];

    if (scope.kind === "unfiled") chips.push({ key: "scope", label: t("unfiled"), onClear: onClearScope });
    if (scope.kind === "folder") {
        const name = overview?.folders.find((folder) => folder.id === scope.id)?.name ?? "…";
        chips.push({ key: "scope", label: t("chip.folder", { name }), onClear: onClearScope });
    }
    if (scope.kind === "group") chips.push({ key: "scope", label: t(`group.${scope.group}`), onClear: onClearScope });
    if (type !== "all") chips.push({ key: "type", label: tTypes(type as Parameters<typeof tTypes>[0]), onClear: onClearType });
    if (date !== null) {
        const preset = presetOf(date, locale);
        chips.push({
            key: "date",
            label: preset === null ? formatValueOnly(date, { locale }) : t(`date.preset.${preset}`),
            onClear: onClearDate,
        });
    }
    if (search.trim().length > 0)
        chips.push({ key: "search", label: t("chip.search", { q: search.trim() }), onClear: onClearSearch });

    if (chips.length === 0) return null;
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {chips.map((chip) => (
                <span
                    key={chip.key}
                    className="inline-flex h-6 max-w-64 items-center gap-1 rounded-full border border-border bg-card ps-2.5 pe-1 text-meta text-foreground"
                >
                    <bdi className="min-w-0 truncate" title={chip.label}>
                        {chip.label}
                    </bdi>
                    <button
                        type="button"
                        onClick={chip.onClear}
                        aria-label={t("chip.remove", { label: chip.label })}
                        className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
                    >
                        <X className="size-3" aria-hidden="true" />
                    </button>
                </span>
            ))}
            {chips.length > 1 ? (
                <button type="button" onClick={onClearAll} className="px-1 text-link text-meta hover:underline">
                    {t("chip.clearAll")}
                </button>
            ) : null}
        </div>
    );
}
