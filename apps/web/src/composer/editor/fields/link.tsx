"use client";

import { normalizeLink } from "@calibra/composer";
import { Link2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import type { FieldControlProps } from "../registries";
import { chipClasses, cn, fieldClasses } from "../ui";

import { FieldShell, fieldId } from "./kit";

/** Shop pages a merchant links to most; one tap fills the field. */
const SHOP_PATHS = ["/deals", "/products", "/categories", "/brands"] as const;

/**
 * A link: a page of this shop (`/category/…`) or a full `http(s)` address, checked with the
 * package's link rule as the merchant types (`javascript:`, `//host` and friends are refused on the
 * server too). An invalid draft is shown, never saved.
 */
export function LinkControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<string | null>) {
    const t = useTranslations("composer.editor");
    const id = fieldId(sectionId, field);
    const [draft, setDraft] = useState(value ?? "");
    const focused = useRef(false);
    useEffect(() => {
        if (!focused.current) setDraft(value ?? "");
    }, [value]);

    const invalid = draft.trim() !== "" && normalizeLink(draft) === null;
    const update = (next: string) => {
        setDraft(next);
        if (next.trim() === "") onChange(null);
        else {
            const link = normalizeLink(next);
            if (link) onChange(link);
        }
    };

    return (
        <FieldShell id={id} field={field} error={invalid ? t("issues.link_invalid") : null} hint={t("fields.linkHint")}>
            <div className="relative">
                <Link2
                    aria-hidden="true"
                    className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <input
                    id={id}
                    type="url"
                    inputMode="url"
                    dir="ltr"
                    autoComplete="off"
                    enterKeyHint="done"
                    spellCheck={false}
                    value={draft}
                    disabled={disabled}
                    placeholder={t("fields.linkPlaceholder")}
                    aria-invalid={invalid || undefined}
                    aria-describedby={`${id}-message`}
                    onFocus={() => {
                        focused.current = true;
                    }}
                    onBlur={() => {
                        focused.current = false;
                    }}
                    onChange={(event) => update(event.target.value)}
                    className={fieldClasses({ invalid, className: "h-11 ps-9 text-start" })}
                />
            </div>
            <fieldset className="flex flex-wrap gap-1.5">
                <legend className="sr-only">{t("fields.linkSuggestions")}</legend>
                {SHOP_PATHS.map((path) => (
                    <button
                        key={path}
                        type="button"
                        disabled={disabled}
                        onClick={() => update(path)}
                        className={cn(chipClasses({ active: draft === path }), "h-7 px-2.5 text-caption")}
                        dir="ltr"
                    >
                        {path}
                    </button>
                ))}
            </fieldset>
        </FieldShell>
    );
}
