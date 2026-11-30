import { checkField, emptyRefs, settingsDefaults } from "./fields";
import { newSectionId } from "./ids";
import {
    pageDefinitionOf,
    type SectionDefinition,
    sectionDefinitionOf,
    type TemplateManifest,
    type ZoneDefinition,
} from "./manifest";
import { checkTheme } from "./theme";
import type { ConstraintReason, DesignDocument, Device, Issue, PageComposition, SectionInstance, ThemeSettings } from "./types";

/**
 * The editing commands. Pure functions over an immutable document (structural sharing): every
 * command returns a new document or the reason it is not allowed. The editor uses `canApply` to
 * disable affordances and explain why; the same constraints are enforced again by the server's
 * validator, so a forged request gets nothing past them.
 */
export type Command =
    | { op: "insert"; page: string; zone: string; index: number; type: string; preset?: string; id?: string }
    | { op: "move"; page: string; id: string; zone: string; index: number }
    | { op: "remove"; page: string; id: string }
    | { op: "duplicate"; page: string; id: string; newId?: string }
    | { op: "hide"; page: string; id: string; device: Device | "both"; hidden: boolean }
    | { op: "setting"; page: string; id: string; key: string; value: unknown }
    | { op: "page_setting"; page: string; key: string; value: unknown }
    | { op: "theme"; patch: Partial<ThemeSettings> }
    | { op: "theme_preset"; preset: string };

export type OpResult = { ok: true; doc: DesignDocument } | { ok: false; reason: ConstraintReason };

const deny = (key: string, params?: ConstraintReason["params"]): OpResult => ({
    ok: false,
    reason: params ? { key: `composer.reasons.${key}`, params } : { key: `composer.reasons.${key}` },
});

/** Where a section sits: page, zone, index. */
export interface SectionLocation {
    zone: string;
    index: number;
    section: SectionInstance;
}

export function findSection(doc: DesignDocument, page: string, id: string): SectionLocation | null {
    const composition = Object.hasOwn(doc.pages, page) ? doc.pages[page] : undefined;
    if (!composition) return null;
    for (const [zone, list] of Object.entries(composition.zones)) {
        const index = list.findIndex((section) => section.id === id);
        if (index >= 0) return { zone, index, section: list[index]! };
    }
    return null;
}

function countType(composition: PageComposition, type: string): number {
    return Object.values(composition.zones).reduce((sum, list) => sum + list.filter((s) => s.type === type).length, 0);
}

function countAll(composition: PageComposition): number {
    return Object.values(composition.zones).reduce((sum, list) => sum + list.length, 0);
}

function withZones(doc: DesignDocument, page: string, zones: Record<string, SectionInstance[]>): DesignDocument {
    const composition = doc.pages[page]!;
    return { ...doc, pages: { ...doc.pages, [page]: { ...composition, zones } } };
}

function zoneFor(manifest: TemplateManifest, page: string, zone: string): ZoneDefinition | undefined {
    return pageDefinitionOf(manifest, page)?.zones.find((z) => z.key === zone);
}

/** Can a section of `definition` live in this page + zone at all (ignoring counts)? */
function placeable(manifest: TemplateManifest, page: string, zone: string, definition: SectionDefinition): OpResult | null {
    const z = zoneFor(manifest, page, zone);
    if (!z) return deny("unknown_zone");
    if (z.locked) return deny("locked_zone");
    if (!definition.pages.includes(page) || !z.accepts.includes(definition.type) || !definition.zones.includes(zone)) {
        return deny("not_allowed_here", { section: definition.label });
    }
    return null;
}

function insertAt(list: SectionInstance[], index: number, section: SectionInstance): SectionInstance[] {
    const next = [...list];
    next.splice(Math.max(0, Math.min(index, next.length)), 0, section);
    return next;
}

/** Applies one command. */
export function applyCommand(doc: DesignDocument, manifest: TemplateManifest, command: Command): OpResult {
    if (command.op === "theme" || command.op === "theme_preset") {
        const patch: Partial<ThemeSettings> | null =
            command.op === "theme"
                ? command.patch
                : (() => {
                      const preset = manifest.theme.presets.find((p) => p.key === command.preset);
                      return preset ? { ...preset.values, preset: preset.key } : null;
                  })();
        if (!patch) return deny("unknown_preset");
        const merged = {
            ...doc.theme,
            ...patch,
            identity: { ...doc.theme.identity, ...patch.identity },
        };
        const errors: Issue[] = [];
        const theme = checkTheme(merged, manifest.theme, emptyRefs(), errors);
        if (errors.length > 0) return deny("invalid_value");
        return { ok: true, doc: { ...doc, theme } };
    }

    const composition = Object.hasOwn(doc.pages, command.page) ? doc.pages[command.page] : undefined;
    const pageDefinition = pageDefinitionOf(manifest, command.page);
    if (!composition || !pageDefinition) return deny("unknown_page");

    switch (command.op) {
        case "insert": {
            const definition = sectionDefinitionOf(manifest, command.type);
            if (!definition || definition.limits.insertable === false) return deny("unknown_section");
            const denied = placeable(manifest, command.page, command.zone, definition);
            if (denied) return denied;
            const max = definition.limits.maxPerPage;
            if (max !== undefined && countType(composition, definition.type) >= max) {
                return max === 1
                    ? deny("unique", { section: definition.label })
                    : deny("max_per_page", { section: definition.label, max });
            }
            if (countAll(composition) >= manifest.limits.maxSectionsPerPage) {
                return deny("page_full", { max: manifest.limits.maxSectionsPerPage });
            }
            const zoneDef = zoneFor(manifest, command.page, command.zone)!;
            const list = composition.zones[command.zone] ?? [];
            if (zoneDef.max !== undefined && list.length >= zoneDef.max) return deny("zone_full", { max: zoneDef.max });
            const preset = definition.presets.find((p) => p.key === command.preset) ?? definition.presets[0];
            const section: SectionInstance = {
                id: command.id ?? newSectionId(),
                type: definition.type,
                v: definition.v,
                settings: { ...settingsDefaults(definition.settings), ...preset?.settings },
            };
            return {
                ok: true,
                doc: withZones(doc, command.page, {
                    ...composition.zones,
                    [command.zone]: insertAt(list, command.index, section),
                }),
            };
        }
        case "move": {
            const found = findSection(doc, command.page, command.id);
            if (!found) return deny("unknown_section");
            const definition = sectionDefinitionOf(manifest, found.section.type);
            if (!definition) return deny("unknown_section");
            const denied = placeable(manifest, command.page, command.zone, definition);
            if (denied) return denied;
            const zones = { ...composition.zones };
            const source = [...(zones[found.zone] ?? [])];
            source.splice(found.index, 1);
            zones[found.zone] = source;
            const target = command.zone === found.zone ? source : (zones[command.zone] ?? []);
            if (command.zone !== found.zone) {
                const zoneDef = zoneFor(manifest, command.page, command.zone)!;
                if (zoneDef.max !== undefined && target.length >= zoneDef.max) return deny("zone_full", { max: zoneDef.max });
                const fromDef = zoneFor(manifest, command.page, found.zone)!;
                if (fromDef.min !== undefined && source.length < fromDef.min) return deny("zone_min", { min: fromDef.min });
            }
            if (command.zone === found.zone && command.index === found.index) return deny("no_change");
            zones[command.zone] = insertAt(target, command.index, found.section);
            return { ok: true, doc: withZones(doc, command.page, zones) };
        }
        case "remove": {
            const found = findSection(doc, command.page, command.id);
            if (!found) return deny("unknown_section");
            const definition = sectionDefinitionOf(manifest, found.section.type);
            if (definition?.limits.required) return deny("required", { section: definition.label });
            const zoneDef = zoneFor(manifest, command.page, found.zone);
            const list = (composition.zones[found.zone] ?? []).filter((s) => s.id !== command.id);
            if (zoneDef?.min !== undefined && list.length < zoneDef.min) return deny("zone_min", { min: zoneDef.min });
            return { ok: true, doc: withZones(doc, command.page, { ...composition.zones, [found.zone]: list }) };
        }
        case "duplicate": {
            const found = findSection(doc, command.page, command.id);
            if (!found) return deny("unknown_section");
            const definition = sectionDefinitionOf(manifest, found.section.type);
            if (!definition?.limits.duplicable)
                return deny("not_duplicable", { section: definition?.label ?? found.section.type });
            const max = definition.limits.maxPerPage;
            if (max !== undefined && countType(composition, definition.type) >= max) {
                return deny("max_per_page", { section: definition.label, max });
            }
            if (countAll(composition) >= manifest.limits.maxSectionsPerPage) {
                return deny("page_full", { max: manifest.limits.maxSectionsPerPage });
            }
            const copy: SectionInstance = {
                ...structuredClone(found.section),
                id: command.newId ?? newSectionId(),
            };
            const slides = copy.settings.slides;
            if (Array.isArray(slides)) {
                copy.settings.slides = slides.map((slide: Record<string, unknown>) => ({ ...slide, id: newSectionId("sl_") }));
            }
            const list = insertAt(composition.zones[found.zone] ?? [], found.index + 1, copy);
            return { ok: true, doc: withZones(doc, command.page, { ...composition.zones, [found.zone]: list }) };
        }
        case "hide": {
            const found = findSection(doc, command.page, command.id);
            if (!found) return deny("unknown_section");
            const definition = sectionDefinitionOf(manifest, found.section.type);
            if (!definition?.deviceVisibility) return deny("not_hideable");
            const hidden = { ...found.section.hidden };
            const devices: Device[] = command.device === "both" ? ["mobile", "desktop"] : [command.device];
            for (const device of devices) {
                if (command.hidden) hidden[device] = true;
                else delete hidden[device];
            }
            const section: SectionInstance = { ...found.section };
            if (Object.keys(hidden).length > 0) section.hidden = hidden;
            else delete section.hidden;
            const list = [...(composition.zones[found.zone] ?? [])];
            list[found.index] = section;
            return { ok: true, doc: withZones(doc, command.page, { ...composition.zones, [found.zone]: list }) };
        }
        case "setting": {
            const found = findSection(doc, command.page, command.id);
            if (!found) return deny("unknown_section");
            const field = sectionDefinitionOf(manifest, found.section.type)?.settings.find((f) => f.key === command.key);
            if (!field) return deny("unknown_setting");
            const check = checkField(field, command.value, [], emptyRefs(), { allowedTones: manifest.theme.tones });
            if (check.errors.length > 0) return deny("invalid_value", { code: check.errors[0]!.code });
            const section: SectionInstance = {
                ...found.section,
                settings: { ...found.section.settings, [command.key]: check.value },
            };
            const list = [...(composition.zones[found.zone] ?? [])];
            list[found.index] = section;
            return { ok: true, doc: withZones(doc, command.page, { ...composition.zones, [found.zone]: list }) };
        }
        case "page_setting": {
            const field = pageDefinition.settings.find((f) => f.key === command.key);
            if (!field) return deny("unknown_setting");
            const check = checkField(field, command.value, [], emptyRefs(), { allowedTones: manifest.theme.tones });
            if (check.errors.length > 0) return deny("invalid_value", { code: check.errors[0]!.code });
            const next = { ...composition, settings: { ...composition.settings, [command.key]: check.value } };
            return { ok: true, doc: { ...doc, pages: { ...doc.pages, [command.page]: next } } };
        }
    }
}

/** Whether a command would succeed, and if not, why (for disabled affordances + tooltips). */
export function canApply(
    doc: DesignDocument,
    manifest: TemplateManifest,
    command: Command,
): { ok: true } | { ok: false; reason: ConstraintReason } {
    const result = applyCommand(doc, manifest, command);
    return result.ok ? { ok: true } : result;
}

/** Named wrappers (same semantics as the `Command` union). */
export const moveSection = (
    doc: DesignDocument,
    manifest: TemplateManifest,
    page: string,
    id: string,
    zone: string,
    index: number,
) => applyCommand(doc, manifest, { op: "move", page, id, zone, index });
export const insertSection = (
    doc: DesignDocument,
    manifest: TemplateManifest,
    page: string,
    zone: string,
    index: number,
    type: string,
    preset?: string,
) => applyCommand(doc, manifest, { op: "insert", page, zone, index, type, preset });
export const removeSection = (doc: DesignDocument, manifest: TemplateManifest, page: string, id: string) =>
    applyCommand(doc, manifest, { op: "remove", page, id });
export const duplicateSection = (doc: DesignDocument, manifest: TemplateManifest, page: string, id: string) =>
    applyCommand(doc, manifest, { op: "duplicate", page, id });
export const setSectionHidden = (
    doc: DesignDocument,
    manifest: TemplateManifest,
    page: string,
    id: string,
    device: Device | "both",
    hidden: boolean,
) => applyCommand(doc, manifest, { op: "hide", page, id, device, hidden });
export const updateSetting = (
    doc: DesignDocument,
    manifest: TemplateManifest,
    page: string,
    id: string,
    key: string,
    value: unknown,
) => applyCommand(doc, manifest, { op: "setting", page, id, key, value });
export const updatePageSetting = (doc: DesignDocument, manifest: TemplateManifest, page: string, key: string, value: unknown) =>
    applyCommand(doc, manifest, { op: "page_setting", page, key, value });
export const updateTheme = (doc: DesignDocument, manifest: TemplateManifest, patch: Partial<ThemeSettings>) =>
    applyCommand(doc, manifest, { op: "theme", patch });
export const applyThemePreset = (doc: DesignDocument, manifest: TemplateManifest, preset: string) =>
    applyCommand(doc, manifest, { op: "theme_preset", preset });
