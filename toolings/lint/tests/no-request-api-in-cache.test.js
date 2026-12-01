import rule from "../rules/no-request-api-in-cache.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("no-request-api-in-cache", rule, {
    valid: [
        /** Request APIs outside any cache scope are the normal render path. */
        'import { cookies } from "next/headers";\nexport async function f() { return (await cookies()).get("x"); }',
        /** The value is read outside and passed in. */
        'async function load(tenant, locale) { "use cache"; return fetchIt(tenant, locale); }\nexport async function page() { const h = await headers(); return load(h.get("x"), "fa"); }',
        /** A private cache is per browser and may read cookies. */
        'async function mine() { "use cache: private"; return (await cookies()).get("x"); }',
        /** A string expression that is not the first statement is not a directive. */
        'async function f() { const a = 1; "use cache"; return headers(); }',
        /** Unrelated methods with similar receivers. */
        'async function f() { "use cache: remote"; const res = await fetch("/x"); return res.headers.get("etag"); }',
    ],
    invalid: [
        {
            code: 'async function f(tenant) { "use cache"; const h = await headers(); return h.get("x"); }',
            errors: [{ messageId: "forbidden", data: { name: "headers" } }],
        },
        {
            code: 'async function f(tenant) { "use cache: remote"; return [await cookies(), await draftMode(), await getLocale()]; }',
            errors: [{ messageId: "forbidden" }, { messageId: "forbidden" }, { messageId: "forbidden" }],
        },
        {
            code: 'export const f = async (tenant) => { "use cache"; return (await apiServer()).storefront; };',
            errors: [{ messageId: "forbidden", data: { name: "apiServer" } }],
        },
        {
            code: 'async function f(tenant) { "use cache"; return items.map(async () => await sessionToken()); }',
            errors: [{ messageId: "forbidden", data: { name: "sessionToken" } }],
        },
        {
            code: '"use cache";\nexport async function f() { return currentTenant(); }',
            errors: [{ messageId: "forbidden", data: { name: "currentTenant" } }],
        },
        {
            code: 'async function f() { "use cache"; await connection(); return next.headers(); }',
            errors: [
                { messageId: "forbidden", data: { name: "connection" } },
                { messageId: "forbidden", data: { name: "headers" } },
            ],
        },
    ],
});
