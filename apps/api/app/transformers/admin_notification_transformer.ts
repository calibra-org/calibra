import { BaseTransformer } from "@adonisjs/core/transformers";

import type AdminNotification from "#models/admin_notification";
import type { NotificationParams } from "#models/admin_notification";
import { displayCustomerLabel } from "#services/notifications/order_customer_label";

/** Renders an i18n key with params in the reader's locale. Injected so the transformer stays pure. */
export type NotificationTranslator = (key: string, params: Record<string, string | number>) => string;

/** The reader-locale word for a customer with no name, phone or email on file. */
const GUEST_KEY = "notifications.order_placed.guest";

/**
 * One bell notification. Carries both the raw i18n keys + params (so a client can re-render in
 * another locale) and the title / body already rendered in the request's `Accept-Language`.
 */
export default class AdminNotificationTransformer extends BaseTransformer<AdminNotification> {
    constructor(
        resource: AdminNotification,
        protected translate: NotificationTranslator = (key) => key,
        /** The listed orders the reader can act on (`#services/notifications/order_attention`). */
        protected actionableOrders: ReadonlySet<number> = new Set(),
    ) {
        super(resource);
    }

    toObject() {
        const n = this.resource;
        const params = n.params ?? {};
        const rendered = this.renderParams(n.type, params);
        return {
            id: Number(n.id),
            type: n.type,
            title_key: n.titleKey,
            body_key: n.bodyKey ?? null,
            params,
            title: this.translate(n.titleKey, rendered),
            body: n.bodyKey === null ? null : this.translate(n.bodyKey, rendered),
            entity_kind: n.entityKind ?? null,
            entity_id: n.entityId === null ? null : Number(n.entityId),
            attention: n.type !== "order.placed" || this.actionableOrders.has(Number(n.entityId)),
            read_at: n.readAt?.toUTC().toISO() ?? null,
            created_at: n.createdAt?.toUTC().toISO() ?? null,
        };
    }

    /**
     * Display-time fixes to the stored params. An order's "placed by" label is masked when an older
     * row stored a raw email or phone, and reads "Guest" when it is blank, so rows written before
     * labels were resolved still render as a sentence. A real label is wrapped in Unicode
     * first-strong isolates (FSI … PDI) so a Latin email or a phone keeps its own direction inside
     * Persian copy instead of dragging the sentence's period to the wrong end.
     */
    private renderParams(type: string, params: NotificationParams): NotificationParams {
        if (type !== "order.placed") return params;
        const customer = displayCustomerLabel(params.customer);
        return { ...params, customer: customer === "" ? this.translate(GUEST_KEY, {}) : `⁨${customer}⁩` };
    }
}
