import type { FieldDefinition, FieldKind } from "@calibra/composer";
import type { ComponentType } from "react";

/**
 * The editor's extension points. Builders register UI here instead of editing the shell:
 *
 * - {@link registerField}: the control for one field kind in the settings panel (`text`, `slides`, …).
 *   A kind without a control is shown read-only.
 * - {@link registerPanel}: a top-bar panel (`theme`, `versions`, …) the shell lists and opens.
 */
export interface FieldControlProps<V = unknown> {
    field: FieldDefinition;
    value: V;
    /** Commits a new value (the store validates it with the package and autosaves). */
    onChange: (value: V) => void;
    /** Section id the field belongs to (`null` for page settings). */
    sectionId: string | null;
    disabled: boolean;
}

const fields = new Map<FieldKind, ComponentType<FieldControlProps<unknown>>>();

export function registerField<V>(kind: FieldKind, component: ComponentType<FieldControlProps<V>>): void {
    fields.set(kind, component as unknown as ComponentType<FieldControlProps<unknown>>);
}

export function fieldControl(kind: FieldKind): ComponentType<FieldControlProps<unknown>> | undefined {
    return fields.get(kind);
}

export interface PanelDefinition {
    key: string;
    /** Message key of the top-bar label. */
    label: string;
    /** A lucide icon component. */
    icon: ComponentType<{ className?: string }>;
    Component: ComponentType<{ onClose: () => void }>;
}

const panels = new Map<string, PanelDefinition>();

export function registerPanel(panel: PanelDefinition): void {
    panels.set(panel.key, panel);
}

export function registeredPanels(): PanelDefinition[] {
    return [...panels.values()];
}
