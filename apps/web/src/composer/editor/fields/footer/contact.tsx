"use client";

import { normalizeEmail, normalizePhone, type PhonesField } from "@calibra/composer";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import type { FieldControlProps } from "../../registries";
import { buttonClasses, cn, fieldClasses, FOCUS_RING } from "../../ui";
import { FieldShell, fieldId } from "../kit";

/**
 * Support phones (`phones`) and the support email (`email`). Each value is checked as it is typed
 * with the package's own rule (the server applies the same one) and committed only when valid; the
 * shop stores the normalized form (Persian digits and separators read, `+98` folded to `0…`).
 */
export function PhonesControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<string[]>) {
    const t = useTranslations("composer.editor");
    const definition = field as PhonesField;
    const id = fieldId(sectionId, field);
    const [drafts, setDrafts] = useState<string[]>(() => (Array.isArray(value) ? value : []));
    const lastSent = useRef<unknown>(value);
    useEffect(() => {
        if (value !== lastSent.current) setDrafts(Array.isArray(value) ? value : []);
    }, [value]);

    const commit = (next: string[]) => {
        setDrafts(next);
        const normalized = next.filter((draft) => draft.trim() !== "").map(normalizePhone);
        if (normalized.some((phone) => phone === null)) return;
        const out = [...new Set(normalized as string[])];
        lastSent.current = out;
        onChange(out);
    };
    const invalid = (draft: string) => draft.trim() !== "" && normalizePhone(draft) === null;
    const error = drafts.some(invalid) ? t("issues.phone_invalid") : null;

    return (
        <FieldShell id={id} field={field} as="heading" error={error}>
            <ul className="flex flex-col gap-1.5">
                {drafts.map((draft, index) => (
                    <li key={index} className="flex gap-1.5">
                        <input
                            id={index === 0 ? id : undefined}
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            enterKeyHint="done"
                            dir="ltr"
                            value={draft}
                            disabled={disabled}
                            aria-invalid={invalid(draft) || undefined}
                            aria-describedby={`${id}-message`}
                            aria-label={`${t("footer.phonePlaceholder")} ${index + 1}`}
                            placeholder={t("footer.phonePlaceholder")}
                            onChange={(event) => commit(drafts.map((other, at) => (at === index ? event.target.value : other)))}
                            className={fieldClasses({ invalid: invalid(draft), className: "h-10 min-w-0 flex-1 text-start" })}
                        />
                        <button
                            type="button"
                            aria-label={t("footer.removePhone")}
                            title={t("footer.removePhone")}
                            disabled={disabled}
                            onClick={() => commit(drafts.filter((_, at) => at !== index))}
                            className={cn(
                                "grid size-10 shrink-0 place-items-center rounded-control text-muted-foreground hover:bg-danger-soft hover:text-danger-ink",
                                FOCUS_RING,
                            )}
                        >
                            <Trash2 aria-hidden="true" className="size-4" />
                        </button>
                    </li>
                ))}
            </ul>
            {drafts.length < definition.max && !disabled ? (
                <button
                    type="button"
                    onClick={() => setDrafts([...drafts, ""])}
                    className={cn(buttonClasses({ variant: "outline", size: "sm" }), "gap-1.5 self-start")}
                >
                    <Plus aria-hidden="true" className="size-4" />
                    {t("footer.addPhone")}
                </button>
            ) : null}
        </FieldShell>
    );
}

export function EmailControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<string | null>) {
    const t = useTranslations("composer.editor");
    const id = fieldId(sectionId, field);
    const [draft, setDraft] = useState(typeof value === "string" ? value : "");
    const lastSent = useRef<unknown>(value);
    useEffect(() => {
        if (value !== lastSent.current) setDraft(typeof value === "string" ? value : "");
    }, [value]);
    const invalid = draft.trim() !== "" && normalizeEmail(draft) === null;
    return (
        <FieldShell id={id} field={field} error={invalid ? t("issues.email_invalid") : null}>
            <input
                id={id}
                type="email"
                inputMode="email"
                autoComplete="off"
                enterKeyHint="done"
                dir="ltr"
                value={draft}
                disabled={disabled}
                aria-invalid={invalid || undefined}
                aria-describedby={`${id}-message`}
                placeholder={t("footer.emailPlaceholder")}
                onChange={(event) => {
                    const next = event.target.value;
                    setDraft(next);
                    const email = next.trim() === "" ? null : normalizeEmail(next);
                    if (next.trim() !== "" && email === null) return;
                    lastSent.current = email;
                    onChange(email);
                }}
                className={fieldClasses({ invalid, className: "h-10 text-start" })}
            />
        </FieldShell>
    );
}
