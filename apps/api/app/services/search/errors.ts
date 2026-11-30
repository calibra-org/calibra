/**
 * The tenant's index is missing (never built, or dropped behind our back). Not an engine outage:
 * the caller falls back to Postgres for this request and schedules a rebuild.
 */
export class SearchIndexMissingError extends Error {
    constructor(readonly tenantId: bigint) {
        super(`search index for tenant ${tenantId} does not exist`);
    }
}
