import { SETTINGS_GROUPS, type SettingsGroupKey } from "#services/settings_groups";

/**
 * Shapes a generic settings group for `/api/v1/admin/settings/:group`: every registered key with its
 * stored value, or the consumer's fallback when the key has never been saved. Values are coerced to
 * the field's declared type so a legacy string-typed row still renders in its control.
 */
export function toSettingsGroup(group: SettingsGroupKey, storage: Record<string, Record<string, unknown>>) {
    const values: Record<string, string | number | boolean> = {};
    for (const [key, field] of Object.entries(SETTINGS_GROUPS[group].fields)) {
        const raw = storage[field.storage.group]?.[field.storage.key];
        values[key] = coerce(raw, field.type, field.fallback);
    }
    return { group, values };
}

function coerce(raw: unknown, type: string, fallback: string | number | boolean): string | number | boolean {
    if (raw === undefined || raw === null) return fallback;
    if (type === "number") {
        const n = typeof raw === "number" ? raw : Number(raw);
        return Number.isFinite(n) ? n : fallback;
    }
    if (type === "boolean") {
        if (typeof raw === "boolean") return raw;
        if (raw === "true" || raw === 1 || raw === "1") return true;
        if (raw === "false" || raw === 0 || raw === "0") return false;
        return fallback;
    }
    return typeof raw === "string" ? raw : String(raw);
}
