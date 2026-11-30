import rule from "../rules/public-loader-shape.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("public-loader-shape", rule, {
    valid: [
        'import { cacheLife, cacheTag } from "next/cache";\nimport { publicApi, type TenantKey } from "./client";',
        'import type { Locale } from "@calibra/shared/i18n";\nimport type { Cart } from "#/lib/data";',
        'export async function categories(tenant: TenantKey, locale: Locale) { "use cache: remote"; return []; }',
        'export const brands = async (tenant: TenantKey) => { "use cache"; return []; };',
        /** Plain helpers need no tenant. */
        "function listQueryString(key: string) { return key; }",
        /** A non-leading string is not a directive. */
        'function f(x: string) { const y = 1; "use cache"; return y; }',
    ],
    invalid: [
        { code: 'import { headers } from "next/headers";', errors: [{ messageId: "forbiddenImport" }] },
        { code: 'import { getLocale } from "next-intl/server";', errors: [{ messageId: "forbiddenImport" }] },
        { code: 'import { sessionToken } from "#/lib/session";', errors: [{ messageId: "forbiddenImport" }] },
        { code: 'import { apiServer } from "#/lib/api";', errors: [{ messageId: "forbiddenImport" }] },
        { code: 'export { getCart } from "#/lib/data";', errors: [{ messageId: "forbiddenImport" }] },
        { code: 'import { currentTenant } from "#/lib/tenant/current-tenant";', errors: [{ messageId: "forbiddenImport" }] },
        { code: 'const m = await import("next/headers");', errors: [{ messageId: "forbiddenImport" }] },
        {
            code: 'export async function categories(locale: Locale) { "use cache"; return []; }',
            errors: [{ messageId: "tenantFirst" }],
        },
        {
            code: 'export async function categories(tenant: string, locale: Locale) { "use cache: remote"; return []; }',
            errors: [{ messageId: "tenantFirst" }],
        },
        {
            code: 'export const deals = async () => { "use cache"; return []; };',
            errors: [{ messageId: "tenantFirst" }],
        },
    ],
});
