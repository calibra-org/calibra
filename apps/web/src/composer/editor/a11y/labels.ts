"use client";

import type { ConstraintReason, SectionInstance } from "@calibra/composer";
import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { useEditorStore } from "../state/context";

type Params = Record<string, string | number>;

/**
 * Resolves the package's `composer.*` message keys. A parameter that is itself a message key (a
 * constraint reason names its section as `composer.sections.hero.label`) is resolved too. A missing
 * key falls back to a readable word instead of throwing, so a builder's new section never breaks
 * the editor before its copy lands.
 */
export function useLabel(): (key: string, params?: Params) => string {
    const t = useTranslations();
    return useCallback(
        (key: string, params?: Params) => {
            const resolved: Params | undefined = params
                ? Object.fromEntries(
                      Object.entries(params).map(([name, value]) => [
                          name,
                          typeof value === "string" && value.startsWith("composer.") && t.has(value) ? t(value) : value,
                      ]),
                  )
                : undefined;
            if (t.has(key)) return t(key, resolved);
            const fallback = key.split(".");
            return (fallback.at(-1) === "label" ? fallback.at(-2) : fallback.at(-1)) ?? key;
        },
        [t],
    );
}

/** The display name of a section instance ("Best sellers"). */
export function useSectionName(): (section: SectionInstance | string) => string {
    const label = useLabel();
    const store = useEditorStore();
    return useCallback(
        (section: SectionInstance | string) => {
            const type = typeof section === "string" ? section : section.type;
            const definition = store.getState().manifest.sections[type];
            return definition ? label(definition.label) : type.replace(/^[^.]+\./, "");
        },
        [label, store],
    );
}

/** The text of a refusal reason ("only once per page"). */
export function useReasonText(): (reason: ConstraintReason) => string {
    const label = useLabel();
    return useCallback(
        (reason: ConstraintReason) => {
            if (reason.key === "composer.reasons.read_only") return label("composer.editor.toolbar.readOnly");
            if (reason.key === "composer.reasons.invalid_value" && typeof reason.params?.code === "string") {
                /** The reason carries only the code: messages that need a limit get the generic sentence. */
                const code = ["text_too_long", "slides_below_recommended"].includes(reason.params.code)
                    ? "setting_invalid"
                    : reason.params.code;
                return label(`composer.editor.issues.${code}`);
            }
            return label(reason.key, reason.params);
        },
        [label],
    );
}
