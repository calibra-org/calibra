import { compose } from "@adonisjs/core/helpers";

import { SampleRecordSchema } from "#database/schema";
import { TenantScoped } from "#models/concerns/tenant_scoped";
import type { SampleRecordKind } from "#services/samples/sample_kinds";

/**
 * The marker of one sample row (`docs/samples.md`): what it marks and the fingerprint it had when it
 * was seeded. The marker goes when the merchant edits the item, so "has a marker" means "still a
 * sample". `entity_id` has no foreign key: join it to the live row.
 */
export default class SampleRecord extends compose(SampleRecordSchema, TenantScoped) {
    static table = "sample_records";

    declare entityKind: SampleRecordKind;
}
