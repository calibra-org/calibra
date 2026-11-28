import { column } from "@adonisjs/lucid/orm";

import { AdminNotificationSchema } from "#database/schema";

/** Interpolation values for a notification's i18n title / body. */
export type NotificationParams = Record<string, string | number>;

/** One in-app notification for one shop admin (the topbar bell). See the create migration. */
export default class AdminNotification extends AdminNotificationSchema {
    static table = "admin_notifications";

    @column({ prepare: (value: unknown) => JSON.stringify(value ?? {}), consume: parseParams })
    declare params: NotificationParams;
}

function parseParams(value: unknown): NotificationParams {
    if (typeof value === "string") {
        try {
            return JSON.parse(value) as NotificationParams;
        } catch {
            return {};
        }
    }
    return (value ?? {}) as NotificationParams;
}
