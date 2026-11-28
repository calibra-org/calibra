import type { HttpContext } from "@adonisjs/core/http";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import { recordAudit } from "#services/admin_audit_log_service";
import { isSettingsGroupKey, type SettingField, SETTINGS_GROUPS, type SettingsGroupKey } from "#services/settings_groups";
import SettingsService from "#services/settings_service";
import { toSettingsGroup } from "#transformers/settings_group_transformer";

/**
 * `GET/PATCH /api/v1/admin/settings/:group` for the groups registered in `#services/settings_groups`
 * (products, tax, advanced). Each group's VineJS schema lives in the registry; writes go through
 * `SettingsService.set`, which invalidates the storage group's cache so the consuming code reads the
 * new value on its next call. Same-value PATCH is a no-op — no write, no audit row.
 */
export default class AdminSettingsGroupsController {
    private settings = new SettingsService();

    async show(ctx: HttpContext) {
        const group = this.resolveGroup(ctx);
        return { data: await this.load(group) };
    }

    async update(ctx: HttpContext) {
        const group = this.resolveGroup(ctx);
        const definition = SETTINGS_GROUPS[group];
        const { values } = await definition.validator.validate(ctx.request.body());
        const fields: Record<string, SettingField | undefined> = definition.fields;
        const before = toSettingsGroup(group, await this.readStorage(group)).values;

        const changed: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(values)) {
            if (value === undefined) continue;
            const field = fields[key];
            if (!field || before[key] === value) continue;
            await this.settings.set(field.storage.group, field.storage.key, value, field.type);
            changed[key] = value;
        }

        if (Object.keys(changed).length > 0) {
            await recordAudit({
                ctx,
                action: `settings.${group}.patch`,
                entityKind: "settings",
                entityId: null,
                payload: changed,
            });
        }

        return { data: await this.load(group) };
    }

    private resolveGroup(ctx: HttpContext): SettingsGroupKey {
        const group = String(ctx.params.group ?? "");
        if (!isSettingsGroupKey(group)) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.settings.unknown_group", {}, "Unknown settings group"),
            );
        }
        return group;
    }

    private async readStorage(group: SettingsGroupKey): Promise<Record<string, Record<string, unknown>>> {
        const storageGroups = [...new Set(Object.values(SETTINGS_GROUPS[group].fields).map((f) => f.storage.group))];
        const entries = await Promise.all(storageGroups.map(async (g) => [g, await this.settings.all(g)] as const));
        return Object.fromEntries(entries);
    }

    private async load(group: SettingsGroupKey) {
        return toSettingsGroup(group, await this.readStorage(group));
    }
}
