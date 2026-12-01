import rule from "../rules/bazaar-shop-link.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("bazaar-shop-link", rule, {
    valid: [
        'import { ShopLink } from "#/templates/bazaar/ui/link";',
        'import { usePathname, useRouter } from "#/lib/i18n/navigation";',
        'import { redirect } from "#/lib/i18n/navigation";',
        'import type { Link } from "#/lib/i18n/navigation";',
        'import { type Link, usePathname } from "#/lib/i18n/navigation";',
        'import type NextLink from "next/link";',
        'import { Link } from "./somewhere-else";',
        'export { usePathname } from "#/lib/i18n/navigation";',
    ],
    invalid: [
        { code: 'import { Link } from "#/lib/i18n/navigation";', errors: [{ messageId: "forbidden" }] },
        { code: 'import { Link, usePathname } from "#/lib/i18n/navigation";', errors: [{ messageId: "forbidden" }] },
        { code: 'import { Link as L } from "#/lib/i18n/navigation";', errors: [{ messageId: "forbidden" }] },
        { code: 'import NextLink from "next/link";', errors: [{ messageId: "forbidden" }] },
        { code: 'export { Link } from "#/lib/i18n/navigation";', errors: [{ messageId: "forbidden" }] },
        { code: 'export { default as NextLink } from "next/link";', errors: [{ messageId: "forbidden" }] },
        { code: 'export * from "next/link";', errors: [{ messageId: "forbidden" }] },
    ],
});
