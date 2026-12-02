"use client";

import { useTranslations } from "next-intl";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

import { Button } from "#/components/ui/button";

/** What a settings form reports to its page header: which `<form>` to submit and whether it can be. */
export interface SettingsSaveState {
    /** The `id` of the form the header's Save submits (`<button form={formId}>`). */
    formId: string;
    /** The form has changes. */
    dirty: boolean;
    /** The changes are valid and nothing is in flight. */
    canSave: boolean;
    isSaving: boolean;
    /** Reset the form to its saved values. */
    onDiscard: () => void;
}

const SaveStateContext = createContext<SettingsSaveState | null>(null);
const SetSaveStateContext = createContext<((state: SettingsSaveState | null) => void) | null>(null);

/**
 * Wraps a settings page so its `PageHeader` (often rendered by a server page) can hold the form's
 * Save (design-system spec §6.8: detail and settings pages save from the header primary, never from
 * a sticky bottom bar). The form below registers its state with {@link useSettingsSave}; the header
 * renders {@link SettingsSaveButton} and {@link SettingsDiscardButton}.
 */
export function SettingsSaveScope({ children }: { children: ReactNode }) {
    const [state, setState] = useState<SettingsSaveState | null>(null);
    return (
        <SetSaveStateContext.Provider value={setState}>
            <SaveStateContext.Provider value={state}>{children}</SaveStateContext.Provider>
        </SetSaveStateContext.Provider>
    );
}

/** Report a form's save state to the page header. A no-op outside a {@link SettingsSaveScope}. */
export function useSettingsSave({ formId, dirty, canSave, isSaving, onDiscard }: SettingsSaveState) {
    const setState = useContext(SetSaveStateContext);
    useEffect(() => {
        setState?.({ formId, dirty, canSave, isSaving, onDiscard });
    }, [setState, formId, dirty, canSave, isSaving, onDiscard]);
    useEffect(() => () => setState?.(null), [setState]);
}

/**
 * The page's one primary: submits the registered form. It stays disabled — which renders as a
 * quiet secondary — until the form has valid changes, so the violet itself says "you have changes".
 * Ctrl/⌘ S saves too.
 */
export function SettingsSaveButton({ label }: { label?: string }) {
    const t = useTranslations("Settings");
    const state = useContext(SaveStateContext);
    const canSave = state?.canSave === true;
    const formId = state?.formId;

    useEffect(() => {
        if (!canSave || formId === undefined) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey) || (event.key ?? "").toLowerCase() !== "s") return;
            const form = document.getElementById(formId);
            if (!(form instanceof HTMLFormElement)) return;
            event.preventDefault();
            form.requestSubmit();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [canSave, formId]);

    return (
        <Button
            variant="primary"
            size="sm"
            type="submit"
            form={formId}
            disabled={!canSave}
            isLoading={state?.isSaving === true}
            data-testid="settings-save"
        >
            {label ?? t("save")}
        </Button>
    );
}

/** A ghost "Discard" beside the header Save, shown only while the form has changes. */
export function SettingsDiscardButton() {
    const t = useTranslations("Settings.groupForms");
    const state = useContext(SaveStateContext);
    if (state === null || !state.dirty) return null;
    return (
        <Button variant="ghost" size="sm" type="button" onClick={state.onDiscard} disabled={state.isSaving}>
            {t("discard")}
        </Button>
    );
}
