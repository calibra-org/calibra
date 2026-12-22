"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { LeaveGuard } from "#/components/record/leave-guard";
import {
    RecordDiscardButton,
    RecordFormScope,
    RecordSaveButton,
    useRecordFormState,
    useRegisterRecordForm,
} from "#/components/record/record-form";

/** What a settings form reports to its page header: which `<form>` to submit and whether it can be. */
export interface SettingsSaveState {
    /** The `id` of the form the header's Save submits (`<button form={formId}>`). */
    formId: string;
    /** The form has changes. */
    dirty: boolean;
    /** The changes are valid and nothing is in flight. */
    canSave: boolean;
    isSaving: boolean;
    /** Why the changes cannot be saved, when more than "nothing changed": a wrong format, equal separators. */
    disabledReason?: string;
    /** Reset the form to its saved values. */
    onDiscard: () => void;
    /** How many fields changed, when the form knows («۳ تغییر ذخیره‌نشده»). */
    dirtyCount?: number;
}

/**
 * Wraps a settings page so its `PageHeader` (often rendered by a server page) can hold the form's
 * Save (design-system spec §6.8). A thin alias of the record pages' `RecordFormScope`
 * (`docs/detail-pages.md` §1.4) in its registration mode: the form below registers with
 * {@link useSettingsSave}; the header (a sticky `RecordHeader`) renders {@link SettingsSaveButton} and,
 * while dirty, «N تغییر ذخیره‌نشده» with a ghost «انصراف». ⌘S / Ctrl+S and the leave guard come from the scope.
 */
export function SettingsSaveScope({ children }: { children: ReactNode }) {
    return (
        <RecordFormScope>
            <SettingsLeaveGuard>{children}</SettingsLeaveGuard>
        </RecordFormScope>
    );
}

/**
 * Arms the record pages' leave guard while the registered settings form has unsaved changes: an
 * in-app link, browser Back or closing the tab asks «تغییرات ذخیره نشده‌اند» first.
 */
function SettingsLeaveGuard({ children }: { children: ReactNode }) {
    const state = useRecordFormState();
    return <LeaveGuard when={state?.dirty === true}>{children}</LeaveGuard>;
}

/** Report a form's save state to the page header. A no-op outside a {@link SettingsSaveScope}. */
export function useSettingsSave({ formId, dirty, canSave, isSaving, disabledReason, onDiscard, dirtyCount }: SettingsSaveState) {
    useRegisterRecordForm({
        formId,
        dirty,
        dirtyCount: dirty ? Math.max(1, dirtyCount ?? 1) : 0,
        canSave,
        isSaving,
        disabledReason,
        discard: onDiscard,
    });
}

/**
 * The page's one primary: submits the registered form. Disabled (the outline look) until the form has
 * valid changes, so the violet itself says "you have changes".
 */
export function SettingsSaveButton({ label }: { label?: string }) {
    const t = useTranslations("Settings");
    return <RecordSaveButton label={label ?? t("save")} data-testid="settings-save" />;
}

/** A ghost "Discard" beside the header Save, shown only while the form has changes. */
export function SettingsDiscardButton() {
    const t = useTranslations("Settings.groupForms");
    return <RecordDiscardButton label={t("discard")} />;
}
