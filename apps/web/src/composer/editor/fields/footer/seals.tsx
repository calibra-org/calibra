"use client";

import { readSeal, type SealProvider, sealVerifyUrl, type TrustSeal, type TrustSealsField } from "@calibra/composer";
import { providerName } from "@calibra/shared/provider-logos";
import { ExternalLink, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import type { FieldControlProps } from "../../registries";
import { useEditorStore } from "../../state/context";
import { buttonClasses, cn, fieldClasses, FOCUS_RING, Spinner } from "../../ui";
import { FieldShell, fieldId } from "../kit";

import { BrandMark } from "./brand-mark";
import { SortableList } from "./sortable";

/**
 * Trust seals (`trust_seals`). The merchant pastes the provider's official embed code; the SERVER
 * reads only the seal's identifiers out of it (`POST /api/editor/seals/parse`), so the pasted HTML
 * is never stored, rendered, or even kept in the document. The identifiers can also be typed
 * (checked with the package's per-provider rule). Configured seals are reordered by drag and drop;
 * each shows the verification page it will link to.
 */
const SEAL_ROWS: Record<SealProvider, { id: "sealId" | "sealDomain"; code: "sealCode" | "sealToken" }> = {
    enamad: { id: "sealId", code: "sealCode" },
    samandehi: { id: "sealId", code: "sealCode" },
    ecunion: { id: "sealDomain", code: "sealToken" },
};

function SealEditor({
    provider,
    onDone,
    onCancel,
}: {
    provider: SealProvider;
    onDone: (seal: TrustSeal) => void;
    onCancel: () => void;
}) {
    const t = useTranslations("composer.editor.footer");
    const store = useEditorStore();
    const [snippet, setSnippet] = useState("");
    const [manual, setManual] = useState(false);
    const [ids, setIds] = useState({ id: "", code: "" });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const typed = readSeal(provider, ids.id, ids.code);

    const read = async () => {
        setBusy(true);
        setError(null);
        const res = await store.api.request<TrustSeal>("POST", "seals/parse", { provider, input: snippet });
        setBusy(false);
        if (res.ok) onDone({ provider: res.data.provider, id: res.data.id, code: res.data.code });
        else setError(t("sealUnrecognized"));
    };

    return (
        <div className="flex flex-col gap-2 rounded-tile border border-accent/40 bg-accent-soft/40 p-2">
            {manual ? (
                <div className="grid grid-cols-2 gap-1.5">
                    {(["id", "code"] as const).map((key) => (
                        <input
                            key={key}
                            type="text"
                            dir="ltr"
                            autoComplete="off"
                            spellCheck={false}
                            enterKeyHint={key === "id" ? "next" : "done"}
                            value={ids[key]}
                            aria-label={t(SEAL_ROWS[provider][key])}
                            placeholder={t(SEAL_ROWS[provider][key])}
                            onChange={(event) => setIds({ ...ids, [key]: event.target.value })}
                            className={fieldClasses({ className: "h-9 min-w-0 text-start" })}
                        />
                    ))}
                </div>
            ) : (
                <textarea
                    dir="ltr"
                    rows={4}
                    spellCheck={false}
                    value={snippet}
                    maxLength={4000}
                    aria-label={t("sealPaste")}
                    placeholder={t("sealPaste")}
                    onChange={(event) => setSnippet(event.target.value)}
                    className={fieldClasses({
                        invalid: error !== null,
                        className: "min-h-24 py-2 font-mono text-caption leading-5",
                    })}
                />
            )}
            {error ? (
                <p role="alert" className="text-body-sm text-danger-ink">
                    {error}
                </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-1.5">
                {manual ? (
                    <button
                        type="button"
                        disabled={!typed}
                        onClick={() => typed && onDone(typed)}
                        className={buttonClasses({ variant: "primary", size: "sm" })}
                    >
                        {t("save")}
                    </button>
                ) : (
                    <button
                        type="button"
                        disabled={busy || snippet.trim() === ""}
                        onClick={() => void read()}
                        className={cn(buttonClasses({ variant: "primary", size: "sm" }), "gap-1.5")}
                    >
                        {busy ? <Spinner className="size-4" /> : null}
                        {busy ? t("sealReading") : t("sealRead")}
                    </button>
                )}
                <button type="button" onClick={onCancel} className={buttonClasses({ variant: "ghost", size: "sm" })}>
                    {t("cancel")}
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setManual(!manual);
                        setError(null);
                    }}
                    className={cn("ms-auto rounded-control text-caption font-medium text-accent-ink underline", FOCUS_RING)}
                >
                    {manual ? t("sealPaste") : t("sealManual")}
                </button>
            </div>
        </div>
    );
}

export function TrustSealsControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<TrustSeal[]>) {
    const t = useTranslations("composer.editor.footer");
    const locale = useLocale();
    const definition = field as TrustSealsField;
    const id = fieldId(sectionId, field);
    const seals = Array.isArray(value) ? value : [];
    const [adding, setAdding] = useState<SealProvider | null>(null);
    const nameOf = (provider: SealProvider) => providerName(provider, locale) ?? provider;
    const remaining = definition.providers.filter((provider) => !seals.some((seal) => seal.provider === provider));

    return (
        <FieldShell id={id} field={field} as="heading">
            <SortableList
                id={id}
                items={seals}
                keyOf={(seal) => seal.provider}
                labelOf={(seal) => nameOf(seal.provider)}
                onMove={onChange}
                disabled={disabled}
            >
                {(seal, index, row) => (
                    <li
                        ref={row.rowProps.ref}
                        style={row.rowProps.style}
                        className={cn(
                            "flex items-center gap-2 rounded-tile border border-border bg-surface p-1.5",
                            row.dragging && "z-10 shadow-float ring-1 ring-accent",
                        )}
                    >
                        {row.handle}
                        <span className="grid size-12 shrink-0 place-items-center rounded-control border border-divider bg-background p-1">
                            <BrandMark code={seal.provider} className="size-full" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-body-sm font-bold text-foreground">{nameOf(seal.provider)}</span>
                            <span dir="ltr" className="truncate text-start text-caption text-muted-foreground">
                                {seal.id} · {seal.code}
                            </span>
                        </span>
                        <a
                            href={sealVerifyUrl(seal)}
                            target="_blank"
                            rel="noopener nofollow"
                            referrerPolicy="origin"
                            aria-label={t("sealVerify")}
                            title={t("sealVerify")}
                            className={cn(
                                "grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground hover:bg-muted",
                                FOCUS_RING,
                            )}
                        >
                            <ExternalLink aria-hidden="true" className="size-4" />
                        </a>
                        <button
                            type="button"
                            aria-label={t("sealRemove")}
                            title={t("sealRemove")}
                            disabled={disabled}
                            onClick={() => onChange(seals.filter((_, at) => at !== index))}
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
            {adding ? (
                <SealEditor
                    key={adding}
                    provider={adding}
                    onCancel={() => setAdding(null)}
                    onDone={(seal) => {
                        onChange([...seals.filter((other) => other.provider !== seal.provider), seal]);
                        setAdding(null);
                    }}
                />
            ) : null}
            {remaining.length > 0 && !disabled && !adding ? (
                <ul className="flex flex-wrap gap-1.5">
                    {remaining.map((provider) => (
                        <li key={provider}>
                            <button
                                type="button"
                                onClick={() => setAdding(provider)}
                                className={cn(
                                    "inline-flex h-10 items-center gap-1.5 rounded-pill border border-border bg-surface ps-1.5 pe-3 text-body-sm text-foreground hover:border-accent hover:text-accent-ink",
                                    FOCUS_RING,
                                )}
                            >
                                <BrandMark code={provider} className="size-7" />
                                <Plus aria-hidden="true" className="size-3.5" />
                                {t("sealAdd", { name: nameOf(provider) })}
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
            <p className="text-caption text-muted-foreground">{t("sealNote")}</p>
        </FieldShell>
    );
}
