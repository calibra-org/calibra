"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { type ChangeEvent, type FormEvent, useEffect, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Textarea } from "#/components/ui/textarea";
import { List, Trash2, Wand2, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { AdminAttributeTerm, LocalizedString } from "#/lib/types";

import { inspectorPanelClassName } from "../../_taxonomy-shared/inspector-surface";
import { SlugInput } from "../../_taxonomy-shared/slug-input";
import { slugify } from "../../_taxonomy-shared/slugify";
import { WorkbenchInspectorIdle } from "../../_taxonomy-shared/workbench-list-parts";

/**
 * Term shape the inspector edits. `description` is local-only today (mirrors tags / brands);
 * the API persists it on POST/PATCH but the listing doesn't echo it back, so the draft
 * carries it and we ship it on save.
 */
export interface AdminAttributeTermDraft extends AdminAttributeTerm {
    description?: LocalizedString;
}

interface TermInspectorProps {
    draft: AdminAttributeTermDraft | null;
    selected: AdminAttributeTermDraft | null;
    locale: Locale;
    submitting: boolean;
    onDraftChange: (draft: AdminAttributeTermDraft) => void;
    onSave: (draft: AdminAttributeTermDraft) => void;
    onDelete: (id: number) => void;
    onClose: () => void;
}

/**
 * The workbench inspector (design-system spec §6.4, shaped like the tag inspector): idle it is one
 * quiet line; creating or editing, its commit is the view's primary and the header's "Add term"
 * demotes to an outline (§5.1 (4)).
 */
export function TermInspector({
    draft,
    selected,
    locale,
    submitting,
    onDraftChange,
    onSave,
    onDelete,
    onClose,
}: TermInspectorProps) {
    const t = useTranslations("AttributeTerms.inspector");
    if (draft === null) return <WorkbenchInspectorIdle icon={List}>{t("empty.idle")}</WorkbenchInspectorIdle>;
    return (
        <InspectorForm
            key={draft.id}
            t={t}
            draft={draft}
            selected={selected}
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
    t: ReturnType<typeof useTranslations<"AttributeTerms.inspector">>;
    draft: AdminAttributeTermDraft;
    selected: AdminAttributeTermDraft | null;
    locale: Locale;
    submitting: boolean;
    onDraftChange: (draft: AdminAttributeTermDraft) => void;
    onSave: (draft: AdminAttributeTermDraft) => void;
    onDelete: (id: number) => void;
    onClose: () => void;
}

function InspectorForm({ t, draft, selected, locale, submitting, onDraftChange, onSave, onDelete, onClose }: InspectorFormProps) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const reasons = useTranslations("Common.reasons");
    const [slugTouched, setSlugTouched] = useState(false);
    const isNew = draft.id < 0;
    /** A pristine edit has nothing to commit: Save stays disabled (secondary) until a field changes (spec §5.1 (9)). */
    const pristine =
        !isNew &&
        selected !== null &&
        (draft.name[editingLocale] ?? "") === (selected.name[editingLocale] ?? "") &&
        draft.slug === selected.slug &&
        (draft.description?.[editingLocale] ?? "") === (selected.description?.[editingLocale] ?? "");

    useEffect(() => {
        if (slugTouched) return;
        const next = slugify(draft.name[editingLocale] ?? "");
        if (draft.slug === next) return;
        onDraftChange({ ...draft, slug: next });
    }, [editingLocale, draft, locale, onDraftChange, slugTouched]);

    const handleNameChange = (event: ChangeEvent<HTMLInputElement>) => {
        onDraftChange({ ...draft, name: { ...draft.name, [editingLocale]: event.target.value } });
    };
    const handleSlugChange = (event: ChangeEvent<HTMLInputElement>) => {
        setSlugTouched(true);
        onDraftChange({ ...draft, slug: event.target.value });
    };
    const handleDescriptionChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
        const current = (draft.description ?? { fa: "", en: "" }) as LocalizedString;
        onDraftChange({ ...draft, description: { ...current, [editingLocale]: event.target.value } });
    };

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (submitting) return;
        if (draft.name[editingLocale]?.trim().length === 0) return;
        onSave(draft);
    };

    return (
        <form onSubmit={handleSubmit} className={inspectorPanelClassName("card")}>
            <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-border border-b ps-4 pe-2">
                <h2 className="min-w-0 truncate font-semibold text-body text-foreground">
                    {isNew ? t("newTitle") : draft.name[editingLocale] || t("untitledHeader")}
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
                    <Label htmlFor="term-name">{t("fields.name.label")}</Label>
                    <Input
                        id="term-name"
                        value={draft.name[editingLocale] ?? ""}
                        onChange={handleNameChange}
                        placeholder={t("fields.name.placeholder")}
                        autoComplete="off"
                        autoFocus={isNew}
                    />
                </div>

                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                        <Label htmlFor="term-slug">{t("fields.slug.label")}</Label>
                        {slugTouched && (
                            <Button
                                type="button"
                                variant="link"
                                size="xs"
                                onClick={() => {
                                    setSlugTouched(false);
                                    onDraftChange({ ...draft, slug: slugify(draft.name[editingLocale] ?? "") });
                                }}
                            >
                                <Wand2 aria-hidden="true" />
                                {t("fields.slug.regenerate")}
                            </Button>
                        )}
                    </div>
                    <SlugInput
                        id="term-slug"
                        value={draft.slug}
                        onChange={handleSlugChange}
                        placeholder={t("fields.slug.placeholder")}
                    />
                    <p className="text-muted-foreground text-meta">{t("fields.slug.hint")}</p>
                </div>

                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="term-description">{t("fields.description.label")}</Label>
                    <Textarea
                        id="term-description"
                        value={draft.description?.[editingLocale] ?? ""}
                        onChange={handleDescriptionChange}
                        placeholder={t("fields.description.placeholder")}
                        rows={3}
                    />
                </div>

                {!isNew && (
                    <dl className="grid grid-cols-1 gap-3 rounded-md bg-inset p-3">
                        <Stat label={t("stats.id")} value={`#${formatNumber(draft.id, locale)}`} />
                    </dl>
                )}
            </div>

            <footer className="flex shrink-0 items-center justify-end gap-2 border-border border-t px-4 py-3">
                <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
                    {t("buttons.cancel")}
                </Button>
                <Button
                    variant="primary"
                    type="submit"
                    isLoading={submitting}
                    disabledReason={
                        draft.name[editingLocale]?.trim().length === 0
                            ? reasons("nameRequired")
                            : pristine
                              ? reasons("nothingChanged")
                              : undefined
                    }
                >
                    {isNew ? t("buttons.create") : t("buttons.save")}
                </Button>
            </footer>
        </form>
    );
}

interface StatProps {
    label: string;
    value: string;
}

function Stat({ label, value }: StatProps) {
    return (
        <div className="flex flex-col gap-0.5">
            <dt className="text-meta text-muted-foreground">{label}</dt>
            <dd className="font-medium text-foreground text-ui tabular-nums">{value}</dd>
        </div>
    );
}
