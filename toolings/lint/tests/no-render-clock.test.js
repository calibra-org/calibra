import rule from "../rules/no-render-clock.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("no-render-clock", rule, {
    valid: [
        /** Client modules render the clock after hydration (`useNow()`), and event handlers run there. */
        '"use client";\nexport function Clock() { return Date.now(); }',
        /** Inside a cache scope the value becomes part of the cached entry. */
        'export async function deals(tenant) { "use cache: remote"; return boundary(Date.now()); }',
        '"use cache";\nexport async function f() { return new Date(); }',
        /** A date built from a value reads no clock. */
        "export function f(at) { return new Date(at).toISOString(); }",
        /** Unrelated members. */
        "export function f(clock) { return clock.now() + Other.random(); }",
    ],
    invalid: [
        {
            code: "export default async function Page() { const now = Date.now(); return now; }",
            errors: [{ messageId: "forbidden", data: { name: "Date.now()" } }],
        },
        {
            code: "export function Section() { return items.map(() => new Date()); }",
            errors: [{ messageId: "forbidden", data: { name: "new Date()" } }],
        },
        {
            code: 'export function f() { "use strict"; return Math.random(); }',
            errors: [{ messageId: "forbidden", data: { name: "Math.random()" } }],
        },
        {
            /** A cache scope elsewhere in the file does not cover this function. */
            code: 'async function cached() { "use cache"; return 1; }\nexport function f() { return Date.now(); }',
            errors: [{ messageId: "forbidden" }],
        },
    ],
});
