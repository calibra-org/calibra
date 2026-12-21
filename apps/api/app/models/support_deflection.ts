import { SupportDeflectionSchema } from "#database/schema";

/**
 * A member who answered «مشکلم حل شد» to a snippet or an incident instead of sending a ticket (deflection metrics).
 *
 * Tenant-scoped (FORCE RLS); queries ride the request transaction.
 */
export default class SupportDeflection extends SupportDeflectionSchema {
    static table = "support_deflections";
}
