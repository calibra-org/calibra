"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { type ChangeEvent, type FormEvent, type ReactNode, useEffect, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { SettingRow } from "#/components/record/setting-row";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Sparkles, Trash2, Wand2, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useAttributeTermCount } from "#/lib/queries/attributes";
import type { AdminAttribute, LocalizedString } from "#/lib/types";

import { inspectorPanelClassName } from "../_taxonomy-shared/inspector-surface";
import { SlugInput } from "../_taxonomy-shared/slug-input";
import { deriveAttributeCode, finishAttributeCode, typeAttributeCode } from "../_taxonomy-shared/slugify";
import { WorkbenchInspectorIdle } from "../_taxonomy-shared/workbench-list-parts";

/**
 * Attribute shape the inspector edits. Extends the read model with a per-locale `name` draft
 * (the API surface only ships the resolved locale's name on read, so the inspector keeps a
 * pair of strings and ships the active one on save).
 */
export interface AdminAttributeDraft extends AdminAttribute {
    nameDraft: LocalizedString;
}

interface AttributeInspectorProps {
    draft: AdminAttributeDraft | null;
    selected: AdminAttributeDraft | null;
    /** Codes the shop's attributes already hold; a new one must differ. */
    usedCodes: ReadonlySet<string>;
    locale: Locale;
    submitting: boolean;
    onDraftChange: (draft: AdminAttributeDraft) => void;
    onSave: (draft: AdminAttributeDraft) => void;
    onDelete: (id: number) => void;
    onClose: () => void;
}

const ORDER_BY_OPTIONS: AdminAttribute["orderBy"][] = ["menu_order", "name", "id"];

/**
 * The workbench inspector (design-system spec §6.4, shaped like the tag inspector): idle it is one
 * quiet line pointing at the header's "Add attribute"; creating or editing, its commit is the view's
 * primary and the header action demotes to an outline (§5.1 (4)). Fields: name, slug (== API `code`, immutable after create), has-archives switch, default
 * term order. The slug input is disabled on edit because the API rejects `code` changes —
 * operators rename via the translation, not the URL key.
 */
export function AttributeInspector({
    draft,
    selected,
    usedCodes,
    locale,
    submitting,
    onDraftChange,
    onSave,
    onDelete,
    onClose,
}: AttributeInspectorProps) {
    const t = useTranslations("Attributes.inspector");

    if (draft === null) {
        return <WorkbenchInspectorIdle icon={Sparkles}>{t("empty.idle")}</WorkbenchInspectorIdle>;
    }

    /** Remount on row swap so inner state (`slugTouched`) resets. */
    return (
        <InspectorForm
            key={draft.id}
            t={t}
            draft={draft}
            selected={selected}
            usedCodes={usedCodes}
            locale={locale}
            submitting={submitting}
            onDraftChange={onDraftChange}
            onSave={onSave}
            onDelete={onDelete}
            onClose={onClose}
        />
    );
}

interface InspectorFormProps {
    t: ReturnType<typeof useTranslations<"Attributes.inspector">>;
    draft: AdminAttributeDraft;
    selected: AdminAttributeDraft | null;
    /** Codes the shop's attributes already hold; a new one must differ. */
    usedCodes: ReadonlySet<string>;
    locale: Locale;
    submitting: boolean;
    onDraftChange: (draft: AdminAttributeDraft) => void;
    onSave: (draft: AdminAttributeDraft) => void;
    onDelete: (id: number) => void;
    onClose: () => void;
}

function InspectorForm({
    t,
    draft,
    selected,
    usedCodes,
    locale,
    submitting,
    onDraftChange,
    onSave,
    onDelete,
    onClose,
}: InspectorFormProps) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const [slugTouched, setSlugTouched] = useState(false);
    const isNew = draft.id < 0;
    /** A pristine edit has nothing to commit: Save stays disabled (secondary) until a field changes (spec §5.1 (9)). */
    const pristine =
        !isNew &&
        selected !== null &&
        (draft.nameDraft[editingLocale] ?? "") === (selected.nameDraft[editingLocale] ?? "") &&
        draft.hasArchives === selected.hasArchives &&
        draft.orderBy === selected.orderBy;
    const tOrderBy = useTranslations("Attributes.orderBy");
    /**
     * The attributes index does not ship a term count (`draft.termCount` is always 0), so the
     * stat reads the terms list's `meta.total` instead — the same query key the list's
     * row-expand uses, so an expanded row and the inspector share one request.
     */
    const termCount = useAttributeTermCount({ attributeId: draft.id, enabled: !isNew });

    /**
     * Auto-derive the `code` (slug) from the name on create only — the field is locked on
     * edit because the API rejects code changes after create.
     */
    useEffect(() => {
        if (!isNew || slugTouched || submitting) return;
        const next = deriveAttributeCode(draft.nameDraft[editingLocale] ?? "", usedCodes);
        if (draft.code === next) return;
        onDraftChange({ ...draft, code: next });
    }, [editingLocale, draft, isNew, onDraftChange, slugTouched, submitting, usedCodes]);

    const reasons = useTranslations("Common.reasons");
    const code = finishAttributeCode(draft.code);
    /** What keeps the commit off, in the form's reading order. */
    const blockedReason = (() => {
        if ((draft.nameDraft[editingLocale] ?? "").trim() === "") return reasons("nameRequired");
        if (isNew && code === "") return t("fields.slug.required");
        if (isNew && usedCodes.has(code)) return t("fields.slug.taken");
        return pristine ? reasons("nothingChanged") : undefined;
    })();

    const handleNameChange = (event: ChangeEvent<HTMLInputElement>) => {
        onDraftChange({
            ...draft,
            nameDraft: { ...draft.nameDraft, [editingLocale]: event.target.value },
            name: { ...draft.name, [editingLocale]: event.target.value },
        });
    };
    const handleSlugChange = (event: ChangeEvent<HTMLInputElement>) => {
        if (!isNew) return;
        setSlugTouched(true);
        onDraftChange({ ...draft, code: typeAttributeCode(event.target.value) });
    };
    const handleHasArchivesChange = (next: boolean | "indeterminate") => {
        onDraftChange({ ...draft, hasArchives: next === true });
    };
    const handleOrderByChange = (value: AdminAttribute["orderBy"]) => {
        onDraftChange({ ...draft, orderBy: value });
    };

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (submitting || blockedReason !== undefined) return;
        onSave(isNew ? { ...draft, code } : draft);
    };

    return (
        <form onSubmit={handleSubmit} className={inspectorPanelClassName("card")}>
            <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-border border-b ps-4 pe-2">
                <h2 className="min-w-0 truncate font-semibold text-body text-foreground">
                    {isNew ? t("newTitle") : draft.nameDraft[editingLocale] || t("untitledHeader")}
                </h2>
                <div className="flex shrink-0 items-center gap-0.5">
                    {!isNew && (
                        <IconButton
                            type="button"
                            size="sm"
                            tone="danger"
                            aria-label={t("deleteAria")}
                            onClick={() => onDelete(draft.id)}
                        >
                            <Trash2 aria-hidden="true" />
                        </IconButton>
                    )}
                    <IconButton type="button" size="sm" aria-label={t("close")} onClick={onClose}>
                        <X aria-hidden="true" />
                    </IconButton>
                </div>
            </header>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="attr-name">{t("fields.name.label")}</Label>
                    <Input
                        id="attr-name"
                        value={draft.nameDraft[editingLocale] ?? ""}
                        onChange={handleNameChange}
                        placeholder={t("fields.name.placeholder")}
                        autoComplete="off"
                        autoFocus={isNew}
                    />
                </div>

                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                        <Label htmlFor="attr-slug">{t("fields.slug.label")}</Label>
                        {isNew && slugTouched && (
                            <Button
                                type="button"
                                variant="link"
                                size="xs"
                                onClick={() => {
                                    setSlugTouched(false);
                                    onDraftChange({
                                        ...draft,
                                        code: deriveAttributeCode(draft.nameDraft[editingLocale] ?? "", usedCodes),
                                    });
                                }}
                            >
                                <Wand2 aria-hidden="true" />
                                {t("fields.slug.regenerate")}
                            </Button>
                        )}
                    </div>
                    <SlugInput
                        id="attr-slug"
                        value={draft.code}
                        onChange={handleSlugChange}
                        placeholder={t("fields.slug.placeholder")}
                        disabled={!isNew}
                    />
                    <p className="text-muted-foreground text-meta">{t("fields.slug.hint")}</p>
                </div>

                <SettingRow
                    htmlFor="attr-archives"
                    label={t("fields.hasArchives.label")}
                    hint={t("fields.hasArchives.hint")}
                    control={
                        <Switch
                            id="attr-archives"
                            checked={draft.hasArchives}
                            onCheckedChange={handleHasArchivesChange}
                            aria-describedby="attr-archives-hint"
                        />
                    }
                />

                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="attr-order-by">{t("fields.orderBy.label")}</Label>
                    <Select value={draft.orderBy} onValueChange={(v) => handleOrderByChange(v as AdminAttribute["orderBy"])}>
                        <SelectTrigger id="attr-order-by">
                            <SelectValue>{tOrderBy(draft.orderBy)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {ORDER_BY_OPTIONS.map((opt) => (
                                <SelectItem key={opt} value={opt}>
                                    {tOrderBy(opt)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <p className="text-muted-foreground text-meta">{t("fields.orderBy.hint")}</p>
                </div>

                {!isNew && (
                    <dl className="grid grid-cols-2 gap-3 rounded-md bg-inset p-3">
                        <Stat
                            label={t("stats.terms")}
                            value={
                                termCount.isPending ? (
                                    <Skeleton className="mt-1 h-4 w-8" />
                                ) : (
                                    formatNumber(termCount.data ?? 0, locale)
                                )
                            }
                        />
                        <Stat label={t("stats.id")} value={`#${formatNumber(draft.id, locale)}`} />
                    </dl>
                )}
            </div>

            <footer className="flex shrink-0 items-center justify-end gap-2 border-border border-t px-4 py-3">
                <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
                    {t("buttons.cancel")}
                </Button>
                <Button variant="primary" type="submit" isLoading={submitting} disabledReason={blockedReason}>
                    {isNew ? t("buttons.create") : t("buttons.save")}
                </Button>
            </footer>
        </form>
    );
}

interface StatProps {
    label: string;
    value: ReactNode;
}

function Stat({ label, value }: StatProps) {
    return (
        <div className="flex flex-col gap-0.5">
            <dt className="text-meta text-muted-foreground">{label}</dt>
            <dd className="font-medium text-foreground text-ui tabular-nums">{value}</dd>
        </div>
    );
}
