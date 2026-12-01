"use client";

import { normalizeSocial, type SocialLink, type SocialLinksField, type SocialNetwork } from "@calibra/composer";
import { providerName } from "@calibra/shared/provider-logos";
import { Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import type { FieldControlProps } from "../../registries";
import { cn, fieldClasses, FOCUS_RING } from "../../ui";
import { FieldShell, fieldId } from "../kit";

import { BrandMark } from "./brand-mark";
import { SortableList } from "./sortable";

/**
 * The shop's social and messenger profiles (`social_links`): one row per network the merchant
 * added (its logo from the shared registry, a handle or a pasted profile link), reordered by drag
 * and drop; the networks not added yet sit below as one-tap chips. Each value is read with the
 * package's per-network rule as it is typed (the server applies the same one) and committed only
 * when every row is valid.
 */
type Row = { network: SocialNetwork; draft: string };

const toRows = (value: unknown): Row[] =>
    Array.isArray(value) ? (value as SocialLink[]).map((link) => ({ network: link.network, draft: link.handle })) : [];

export function SocialLinksControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<SocialLink[]>) {
    const t = useTranslations("composer.editor");
    const locale = useLocale();
    const definition = field as SocialLinksField;
    const id = fieldId(sectionId, field);
    const [rows, setRows] = useState<Row[]>(() => toRows(value));
    const lastSent = useRef<unknown>(value);
    useEffect(() => {
        if (value !== lastSent.current) setRows(toRows(value));
    }, [value]);

    const nameOf = (network: SocialNetwork) => providerName(network, locale) ?? network;
    const invalid = (row: Row) => row.draft.trim() !== "" && normalizeSocial(row.network, row.draft) === null;

    const commit = (next: Row[]) => {
        setRows(next);
        const out: SocialLink[] = [];
        for (const row of next) {
            if (row.draft.trim() === "") continue;
            const handle = normalizeSocial(row.network, row.draft);
            if (handle === null) return;
            out.push({ network: row.network, handle });
        }
        lastSent.current = out;
        onChange(out);
    };

    const remaining = definition.networks.filter((network) => !rows.some((row) => row.network === network));
    const error = rows.some(invalid) ? t("issues.social_invalid") : null;

    return (
        <FieldShell id={id} field={field} as="heading" error={error}>
            <SortableList
                id={id}
                items={rows}
                keyOf={(row) => row.network}
                labelOf={(row) => t("footer.dragSocial", { network: nameOf(row.network) })}
                onMove={commit}
                disabled={disabled}
            >
                {(row, index, sortable) => (
                    <li
                        ref={sortable.rowProps.ref}
                        style={sortable.rowProps.style}
                        className={cn(
                            "flex items-center gap-1.5 rounded-tile border border-border bg-surface p-1.5",
                            sortable.dragging && "z-10 shadow-float ring-1 ring-accent",
                        )}
                    >
                        {sortable.handle}
                        <span
                            className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-foreground"
                            title={nameOf(row.network)}
                        >
                            <BrandMark code={row.network} className="size-4" />
                        </span>
                        <input
                            type="text"
                            dir="ltr"
                            autoComplete="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            enterKeyHint="done"
                            inputMode={row.network === "whatsapp" ? "tel" : "url"}
                            value={row.draft}
                            disabled={disabled}
                            aria-label={nameOf(row.network)}
                            aria-invalid={invalid(row) || undefined}
                            aria-describedby={`${id}-message`}
                            placeholder={t("footer.socialPlaceholder")}
                            onChange={(event) =>
                                commit(rows.map((other, at) => (at === index ? { ...other, draft: event.target.value } : other)))
                            }
                            className={fieldClasses({ invalid: invalid(row), className: "h-9 min-w-0 flex-1 text-start" })}
                        />
                        <button
                            type="button"
                            aria-label={t("footer.removeSocial", { network: nameOf(row.network) })}
                            title={t("footer.removeSocial", { network: nameOf(row.network) })}
                            disabled={disabled}
                            onClick={() => commit(rows.filter((_, at) => at !== index))}
                            className={cn(
                                "grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground hover:bg-danger-soft hover:text-danger-ink",
                                FOCUS_RING,
                            )}
                        >
                            <Trash2 aria-hidden="true" className="size-4" />
                        </button>
                    </li>
                )}
            </SortableList>
            {remaining.length > 0 && !disabled ? (
                <div className="flex flex-col gap-1.5">
                    <span className="text-caption text-muted-foreground">{t("footer.addSocial")}</span>
                    <ul className="flex flex-wrap gap-1.5">
                        {remaining.map((network) => (
                            <li key={network}>
                                <button
                                    type="button"
                                    onClick={() => setRows([...rows, { network, draft: "" }])}
                                    className={cn(
                                        "inline-flex h-9 items-center gap-1.5 rounded-pill border border-border bg-surface px-3 text-body-sm text-foreground hover:border-accent hover:text-accent-ink",
                                        FOCUS_RING,
                                    )}
                                >
                                    <BrandMark code={network} className="size-4" />
                                    {nameOf(network)}
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
        </FieldShell>
    );
}
