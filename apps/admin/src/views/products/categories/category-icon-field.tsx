"use client";

import { defaultCategoryIcon, suggestCategoryIcons } from "@raayti/shared/category-icons";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { IconField } from "#/components/icon-picker/icon-field";
import { IconGlyph } from "#/components/icon-picker/icon-glyph";
import { Button } from "#/components/ui/button";
import { Label } from "#/components/ui/label";
import { LayoutGrid, X } from "#/icons";

interface CategoryIconFieldProps {
    value: string | null;
    /** The category's name in the editing locale (suggestions + the automatic preview). */
    categoryName: string;
    onChange: (icon: string | null) => void;
}

/**
 * The «پیشنهادی» section for a category: icons derived from its name (best first), then the current
 * pick so it stays one click away. The picker drops any name lucide does not have.
 */
export function categoryIconSuggestions(categoryName: string, current: string | null): string[] {
    const out = suggestCategoryIcons(categoryName, 8);
    if (current !== null && !out.includes(current)) out.push(current);
    return out;
}

/**
 * The category form's icon field, one consumer of the shared `IconField`: a preview tile with the
 * icon's name, "choose / change" opening the picker (suggestions from the category name, its own
 * recent list), and "clear" back to automatic. With no pick the preview shows what the storefront
 * will use on its own (the name-based default, else the generic grid glyph), dimmed.
 */
export function CategoryIconField({ value, categoryName, onChange }: CategoryIconFieldProps) {
    const t = useTranslations("Categories.inspector.icon");
    const automatic = defaultCategoryIcon(categoryName);
    const suggestions = useMemo(() => categoryIconSuggestions(categoryName, value), [categoryName, value]);

    return (
        <div className="flex flex-col gap-1.5">
            <Label id="cat-icon-label">{t("label")}</Label>
            {/** A compact row (spec §6.4): a 32px glyph tile, the current choice, then change / clear. */}
            <div className="flex items-start gap-3">
                <span
                    className={
                        value === null
                            ? "grid size-8 shrink-0 place-items-center rounded-md border border-input border-dashed text-muted-foreground"
                            : "grid size-8 shrink-0 place-items-center rounded-md bg-muted text-foreground"
                    }
                >
                    {value !== null ? (
                        <IconGlyph name={value} className="size-4" />
                    ) : automatic !== null ? (
                        <IconGlyph name={automatic} className="size-4" />
                    ) : (
                        <LayoutGrid aria-hidden="true" className="size-4" />
                    )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate font-medium text-foreground text-ui">
                            {value === null ? t("automatic") : <bdi dir="ltr">{value}</bdi>}
                        </span>
                        <span className="text-muted-foreground text-meta">
                            {value === null ? t("automaticHint") : t("pickedHint")}
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <IconField
                            value={value}
                            onChange={onChange}
                            suggestions={suggestions}
                            labels={{ suggested: t("suggested"), clear: t("none") }}
                            recentKey="categories"
                            aria-describedby="cat-icon-label"
                            renderTrigger={(props) => (
                                <Button {...props} variant="outline" size="xs">
                                    {value === null ? t("choose") : t("change")}
                                </Button>
                            )}
                        />
                        {value !== null ? (
                            <Button type="button" variant="ghost" size="xs" onClick={() => onChange(null)}>
                                <X aria-hidden="true" />
                                {t("clear")}
                            </Button>
                        ) : null}
                    </div>
                </div>
            </div>
        </div>
    );
}
