import type PlatformLead from "#models/platform_lead";
import { maskRecipient } from "#services/messaging/phone";

/**
 * Wire shape for a console lead row. The full phone is included (operators call it back and the
 * console copies it); `phone_masked` is what the list displays. The IP / UA hashes never leave the
 * API: they exist for spotting abuse in SQL, not for the console.
 */
export function toPlatformLead(lead: PlatformLead) {
    return {
        id: Number(lead.id),
        phone: lead.phone,
        phone_masked: maskRecipient(lead.phone),
        shop_name: lead.shopName ?? null,
        source_ref: lead.sourceRef ?? null,
        status: lead.status,
        note: lead.note ?? null,
        submit_count: Number(lead.submitCount),
        created_at: lead.createdAt.toISO(),
        last_submitted_at: lead.lastSubmittedAt.toISO(),
        contacted_at: lead.contactedAt?.toISO() ?? null,
        contacted_by: lead.contactedBy === null ? null : Number(lead.contactedBy),
    };
}
