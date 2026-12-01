"use client";

import { findSection, pageDefinitionOf } from "@calibra/composer";
import type { FieldDefinition, SectionInstance } from "@calibra/composer";
import { ArrowLeft, CloudCheck, Info } from "lucide-react";
import { useTranslations } from "next-intl";
import { createElement, memo, type ReactNode, useEffect, useRef, useState } from "react";

import { useLabel, useReasonText, useSectionName } from "../a11y/labels";
import { SectionIcon } from "../gallery/section-icon";
import type { HintTone, ShownHint } from "../hints-ui/collect";
import { FieldHint, HintList, HintSummary } from "../hints-ui/hint-list";
import { useSectionHintView } from "../hints-ui/use-hints";
import { ContactSources } from "../pages-ui/contact-sources";
import { TranslationsButton } from "../i18n/translations-view";
import { fieldControl } from "../registries";
import { useEditor } from "../state/context";
import { useSectionCommands } from "../toolbar/use-section-commands";
import { cn, FOCUS_RING, ScrollArea, Sheet, Switch } from "../ui";

import { type SettingsTarget, useEditorUi } from "./editor-ui";
import { useMediaQuery } from "./use-media-query";

/**
 * Section (or page) settings, rendered from the schema: one column, "Content" then "Appearance",
 * every control from the field registry, live preview through autosave, no Save button. On a phone-
 * sized editor they are a half-height bottom sheet (`SettingsSheet`); on a wider one they drill into
 * the editor's single sidebar in place of the outline (`SettingsDrill`), with a back arrow and the
 * section's name, so the canvas never changes width or zoom when settings open or close.
 */
export function SettingsSheet() {
    const ui = useEditorUi();
    const wide = useMediaQuery("(min-width: 48rem)");
    const target = ui.settings;
    const titleText = useTitle(target);
    if (wide) return null;
    return (
        <Sheet
            open={target !== null}
            onOpenChange={(open) => !open && ui.closeSettings()}
            title={titleText}
            detent="half"
            scrollArea
            headerEnd={target?.kind === "section" ? <TranslationsButton sectionId={target.id} /> : undefined}
        >
            {target ? <SettingsBody key={targetKey(target)} target={target} /> : null}
        </Sheet>
    );
}

/** The settings as the sidebar's drill-in view (wide editor). */
export function SettingsDrill({ target }: { target: SettingsTarget }) {
    const t = useTranslations("composer.editor.settings");
    const ui = useEditorUi();
    const titleText = useTitle(target);
    return (
        <section aria-label={titleText} data-testid="composer-settings" className="cmp-dock flex min-h-0 flex-1 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 border-b border-divider ps-1.5 pe-3">
                <button
                    type="button"
                    aria-label={t("back")}
                    title={t("back")}
                    onClick={ui.closeSettings}
                    className={cn("grid size-8 shrink-0 place-items-center rounded-full hover:bg-muted", FOCUS_RING)}
                    data-testid="composer-settings-close"
                >
                    <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                </button>
                <TargetIcon target={target} />
                <h2 className="min-w-0 flex-1 truncate text-body font-bold">{titleText}</h2>
                {target.kind === "section" ? <TranslationsButton sectionId={target.id} /> : null}
            </div>
            <ScrollArea className="min-h-0 flex-1" label={titleText}>
                <SettingsBody key={targetKey(target)} target={target} />
            </ScrollArea>
            <p className="flex shrink-0 items-center gap-1.5 border-t border-divider px-3 py-2 text-caption text-muted-foreground">
                <CloudCheck aria-hidden="true" className="size-3.5" />
                {t("autosave")}
            </p>
        </section>
    );
}

const NO_SETTINGS: Record<string, unknown> = {};

const targetKey = (target: SettingsTarget) => (target.kind === "page" ? "page" : target.id);

function useTitle(target: SettingsTarget | null): string {
    const t = useTranslations("composer.editor.settings");
    const nameOf = useSectionName();
    const section = useEditor((s) =>
        target?.kind === "section" ? (findSection(s.doc, s.page, target.id)?.section ?? null) : null,
    );
    if (!target) return "";
    if (target.kind === "page") return t("pageTitle");
    return t("title", { name: section ? nameOf(section) : "" });
}

function TargetIcon({ target }: { target: SettingsTarget }) {
    const icon = useEditor((s) =>
        target.kind === "section"
            ? s.manifest.sections[findSection(s.doc, s.page, target.id)?.section.type ?? ""]?.icon
            : undefined,
    );
    return (
        <span className="grid size-7 shrink-0 place-items-center rounded-control bg-accent-soft text-accent-ink">
            <SectionIcon name={icon} className="size-4" />
        </span>
    );
}

/** Fields shown for these settings: not bookkeeping, and their `visibleWhen` condition holds. */
function visibleFields(fields: readonly FieldDefinition[], settings: Record<string, unknown>): FieldDefinition[] {
    return fields.filter(
        (field) =>
            !field.hidden &&
            field.kind !== "legacy_source" &&
            (!field.visibleWhen || settings[field.visibleWhen.field] === field.visibleWhen.equals),
    );
}

function SettingsBody({ target }: { target: SettingsTarget }) {
    const t = useTranslations("composer.editor.settings");
    const manifest = useEditor((s) => s.manifest);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    /** Stable references only (the section instance, the page's settings object), or the store loops. */
    const section = useEditor((s) =>
        target.kind === "section" ? (findSection(s.doc, s.page, target.id)?.section ?? null) : null,
    );
    const pageSettings = useEditor((s) => s.doc.pages[s.page]?.settings ?? NO_SETTINGS);
    const pageKey = useEditor((s) => s.page);
    const label = useLabel();
    const hintView = useSectionHintView(target.kind === "section" ? target.id : "");
    const bodyRef = useRef<HTMLDivElement | null>(null);
    const focusField = target.kind === "section" ? target.focusField : undefined;
    const focusSeq = target.kind === "section" ? target.focusSeq : undefined;

    useEffect(() => {
        if (!focusField) return;
        const row = bodyRef.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(focusField)}"]`);
        row?.scrollIntoView({ block: "center" });
        row?.querySelector<HTMLElement>("input, textarea, button, [tabindex]")?.focus();
    }, [focusField, focusSeq]);

    if (target.kind === "section" && !section) {
        return null;
    }

    const definition = section ? manifest.sections[section.type] : undefined;
    const fields = target.kind === "page" ? (pageDefinitionOf(manifest, pageKey)?.settings ?? []) : (definition?.settings ?? []);
    const values = section ? section.settings : pageSettings;
    const shown = visibleFields(fields, values);
    const content = shown.filter((field) => (field.group ?? "content") === "content");
    const appearance = shown.filter((field) => field.group === "appearance");
    const primary = section ? hintView.primary : null;
    const primaryField = primary?.field ? fields.find((field) => field.key === primary.field) : undefined;
    /** A field's own line: its hint, unless it is the summary's (said once, at the top). */
    const rowProps = (field: FieldDefinition) => ({
        hint: section ? hintView.byField.get(field.key) : undefined,
        attention: primary?.field === field.key ? primary.tone : undefined,
    });

    return (
        <div ref={bodyRef} className="flex flex-col gap-5 p-3 pb-6" data-testid="composer-settings-body">
            {!writable ? (
                <p className="flex items-center gap-2 rounded-control bg-muted px-3 py-2 text-body-sm text-muted-foreground">
                    <Info aria-hidden="true" className="size-4 shrink-0" />
                    {t("readOnly")}
                </p>
            ) : null}
            {primary && section ? (
                <HintSummary sectionId={section.id} hint={primary} fieldLabel={primaryField ? label(primaryField.label) : null} />
            ) : null}
            {hintView.general.length > 0 && section ? <HintList sectionId={section.id} hints={hintView.general} /> : null}
            {content.length > 0 ? (
                <Group title={t("content")}>
                    {content.map((field) => (
                        <FieldRow
                            key={field.key}
                            field={field}
                            sectionId={section?.id ?? null}
                            sectionType={section?.type ?? null}
                            value={values[field.key]}
                            disabled={!writable}
                            {...rowProps(field)}
                        />
                    ))}
                </Group>
            ) : null}
            {section?.type === "bazaar.contact_details" ? <ContactSources /> : null}
            {content.length === 0 && section ? (
                <p className="rounded-control bg-muted px-3 py-2.5 text-body-sm leading-6 text-muted-foreground">
                    {appearance.length === 0 ? t("noSettings") : t("managed")}
                </p>
            ) : null}
            {appearance.length > 0 || (section && definition?.deviceVisibility) ? (
                <Group title={t("appearance")}>
                    {appearance.map((field) => (
                        <FieldRow
                            key={field.key}
                            field={field}
                            sectionId={section?.id ?? null}
                            sectionType={section?.type ?? null}
                            value={values[field.key]}
                            disabled={!writable}
                            {...rowProps(field)}
                        />
                    ))}
                    {section && definition?.deviceVisibility ? <Visibility section={section} disabled={!writable} /> : null}
                </Group>
            ) : null}
        </div>
    );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-4">
            <h3 className="text-caption font-bold tracking-wide text-muted-foreground uppercase">{title}</h3>
            {children}
        </section>
    );
}

function Visibility({ section, disabled }: { section: SectionInstance; disabled: boolean }) {
    const t = useTranslations("composer.editor");
    const commands = useSectionCommands();
    return (
        <div className="flex flex-col" data-field="visibility">
            <span className="pb-1 text-body-sm font-bold">{t("settings.visibility")}</span>
            <Switch
                checked={section.hidden?.mobile !== true}
                onCheckedChange={(next) => commands.setHidden(section.id, "mobile", !next)}
                label={t("toolbar.showOnMobile")}
                disabled={disabled}
                className="min-h-10 py-1"
            />
            <Switch
                checked={section.hidden?.desktop !== true}
                onCheckedChange={(next) => commands.setHidden(section.id, "desktop", !next)}
                label={t("toolbar.showOnDesktop")}
                disabled={disabled}
                className="min-h-10 py-1"
            />
        </div>
    );
}

/**
 * One setting. Memoized on its own value (the document shares every setting a change did not touch),
 * so typing in one field re-renders that field, not the whole form.
 */
const FieldRow = memo(function FieldRow({
    field,
    sectionId,
    sectionType,
    value,
    disabled,
    hint,
    attention,
}: {
    field: FieldDefinition;
    sectionId: string | null;
    sectionType: string | null;
    value: unknown;
    disabled: boolean;
    /** This field's own hint (a quiet caption under it). */
    hint?: ShownHint;
    /** The panel summary is about this field: a quiet bar beside it, no repeated sentence. */
    attention?: HintTone;
}) {
    const t = useTranslations("composer.editor");
    const label = useLabel();
    const nameOf = useSectionName();
    const reasonText = useReasonText();
    const commands = useSectionCommands();
    const [error, setError] = useState<string | null>(null);
    const Control = fieldControl(field.kind);

    if (!Control) {
        return (
            <div className="flex flex-col gap-1" data-field={field.key}>
                <span className="text-body-sm font-bold">{label(field.label)}</span>
                <p className="text-body-sm text-muted-foreground">{t("fields.unsupported")}</p>
            </div>
        );
    }

    const onChange = (next: unknown) => {
        const fieldName = label(field.label);
        const reason =
            sectionId && sectionType
                ? commands.setting(
                      sectionId,
                      field.key,
                      next,
                      t("history.setting", { field: fieldName, name: nameOf(sectionType) }),
                  )
                : commands.pageSetting(field.key, next, t("history.pageSetting", { field: fieldName }));
        setError(reason ? reasonText(reason) : null);
    };

    return (
        <div className="relative" data-attention={attention}>
            {attention ? (
                <span
                    aria-hidden="true"
                    className={cn(
                        "absolute inset-y-0.5 -start-2 w-0.5 rounded-pill",
                        attention === "warning" ? "bg-warning/70" : "bg-border-strong",
                    )}
                />
            ) : null}
            {createElement(Control, { field, value, onChange, sectionId, disabled })}
            {error ? (
                <p role="alert" className="pt-1 text-body-sm text-danger-ink">
                    {error}
                </p>
            ) : null}
            {!error && hint && sectionId ? <FieldHint sectionId={sectionId} hint={hint} /> : null}
        </div>
    );
});
