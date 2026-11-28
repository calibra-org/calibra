import { BaseTransformer } from "@adonisjs/core/transformers";

import type AdminNotification from "#models/admin_notification";

/** Renders an i18n key with params in the reader's locale. Injected so the transformer stays pure. */
export type NotificationTranslator = (key: string, params: Record<string, string | number>) => string;

/**
 * One bell notification. Carries both the raw i18n keys + params (so a client can re-render in
 * another locale) and the title / body already rendered in the request's `Accept-Language`.
 */
export default class AdminNotificationTransformer extends BaseTransformer<AdminNotification> {
    constructor(
        resource: AdminNotification,
        protected translate: NotificationTranslator = (key) => key,
    ) {
        super(resource);
    }

    toObject() {
        const n = this.resource;
        const params = n.params ?? {};
        return {
            id: Number(n.id),
            type: n.type,
            title_key: n.titleKey,
            body_key: n.bodyKey ?? null,
            params,
            title: this.translate(n.titleKey, params),
            body: n.bodyKey === null ? null : this.translate(n.bodyKey, params),
            entity_kind: n.entityKind ?? null,
            entity_id: n.entityId === null ? null : Number(n.entityId),
            read_at: n.readAt?.toUTC().toISO() ?? null,
            created_at: n.createdAt?.toUTC().toISO() ?? null,
        };
    }
}
