/**
 * Control-plane query hooks, split per domain (`tenants`, `plans`, …) and re-exported here so call
 * sites keep importing from `#/lib/queries`.
 */
export * from "./billing";
export * from "./health";
export * from "./invoices";
export * from "./leads";
export * from "./lifecycle";
export * from "./plans";
export * from "./templates";
export * from "./tenants";
export * from "./infrastructure";
export * from "./signup";
export * from "./accounts";
export * from "./support";
