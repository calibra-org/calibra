"use client";

import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useState } from "react";

import { Button } from "#/components/ui/button";
import { Label } from "#/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { Spinner } from "#/components/ui/spinner";
import { LayoutGrid, X } from "#/icons";

import { CategoryIconGlyph } from "./category-icon-glyph";
import { automaticIcon } from "./icon-search";

/** The catalogue (names + `lucide-react/dynamic`) is a separate chunk, fetched when the picker first opens. */
const IconPickerPanel = dynamic(() => import("./icon-picker-panel").then((m) => m.IconPickerPanel), {
    ssr: false,
    loading: () => (
        <div className="grid h-72 w-[min(22rem,calc(100vw-2rem))] place-items-center">
            <Spinner size="sm" />
        </div>
    ),
});

interface CategoryIconFieldProps {
    value: string | null;
    /** The category's name in the editing locale (suggestions + the automatic preview). */
    categoryName: string;
    locale: "fa" | "en";
    onChange: (icon: string | null) => void;
}

/**
 * The category form's icon field: a preview tile with the icon's name, "choose / change" opening the
 * searchable picker, and "clear" back to automatic. With no pick the preview shows what the
 * storefront will use on its own (the name-based default, else the generic grid glyph), dimmed.
 */
export function CategoryIconField({ value, categoryName, locale, onChange }: CategoryIconFieldProps) {
    const t = useTranslations("Categories.inspector.icon");
    const [open, setOpen] = useState(false);
    const automatic = automaticIcon(categoryName);

    return (
        <div className="grid gap-2">
            <Label id="cat-icon-label">{t("label")}</Label>
            <div className="flex items-start gap-3 rounded-lg border border-border/60 p-3">
                <span
                    className={
                        value === null
                            ? "grid size-12 shrink-0 place-items-center rounded-md border border-dashed bg-muted/40 text-muted-foreground"
                            : "grid size-12 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"
                    }
                >
                    {value !== null ? (
                        <CategoryIconGlyph name={value} className="size-6" />
                    ) : automatic !== null ? (
                        <CategoryIconGlyph name={automatic} className="size-6" />
                    ) : (
                        <LayoutGrid aria-hidden="true" className="size-6" />
                    )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate font-medium text-foreground text-sm">
                            {value === null ? (
                                t("automatic")
                            ) : (
                                <bdi dir="ltr" className="font-mono">
                                    {value}
                                </bdi>
                            )}
                        </span>
                        <span className="text-muted-foreground text-xs">
                            {value === null ? t("automaticHint") : t("pickedHint")}
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <Popover open={open} onOpenChange={setOpen}>
                            <PopoverTrigger
                                render={(props) => (
                                    <Button
                                        {...props}
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        aria-describedby="cat-icon-label"
                                    >
                                        {value === null ? t("choose") : t("change")}
                                    </Button>
                                )}
                            />
                            <PopoverContent align="start" className="p-3">
                                <IconPickerPanel
                                    value={value}
                                    categoryName={categoryName}
                                    locale={locale}
                                    onSelect={(icon) => {
                                        onChange(icon);
                                        setOpen(false);
                                    }}
                                />
                            </PopoverContent>
                        </Popover>
                        {value !== null ? (
                            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
                                <X className="size-3.5" aria-hidden="true" />
                                {t("clear")}
                            </Button>
                        ) : null}
                    </div>
                </div>
            </div>
        </div>
    );
}
