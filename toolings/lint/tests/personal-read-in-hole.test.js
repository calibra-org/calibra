import { fileURLToPath } from "node:url";

import rule from "../rules/personal-read-in-hole.js";

import { ruleTester } from "./helpers.js";

/** A real bazaar page with a `loading.tsx` beside it. */
const CART_PAGE = fileURLToPath(
    new URL("../../../apps/web/src/app/bazaar/[tenant]/[locale]/(shop)/cart/page.tsx", import.meta.url),
);

ruleTester.run("personal-read-in-hole", rule, {
    valid: [
        /** The read happens in the hole's render callback, not in the route component's body. */
        `import { getProductAlerts } from "#/lib/data";
         import { ShopperHole } from "#/lib/live-hole";
         export default function Page() {
             return <ShopperHole returnTo="/account/alerts" fallback={null}>{async () => <List alerts={await getProductAlerts(1)} />}</ShopperHole>;
         }`,
        /** A component rendered under Suspense may read whatever it likes. */
        `import { getCart } from "#/lib/data";
         async function CartHole() { const cart = await getCart(); return <Cart cart={cart} />; }
         export default function Page() { return <Suspense fallback={null}><CartHole /></Suspense>; }`,
        /** Public, cached loaders belong in the shell. */
        `import { getCategories, getShopProfile } from "#/lib/data";
         export default async function Page() { const [c, p] = await Promise.all([getCategories(), getShopProfile()]); return <X c={c} p={p} />; }`,
        /** Route params are part of the shell. */
        "export default async function Page({ params }) { const { locale } = await params; return locale; }",
        /** A route that blocks on purpose. */
        `import { getMe } from "#/lib/data";
         export const instant = false;
         export default async function Layout() { return (await getMe()) ? 1 : 0; }`,
        /** Same names from another module are not the storefront's personal loaders. */
        `import { getMe } from "./fixtures";
         export default async function Page() { return getMe(); }`,
        /** A page whose segment has a `loading.tsx` already streams into that boundary. */
        {
            code: `import { loadCart } from "#/lib/data";
                   export default async function CartPage({ searchParams }) { const q = await searchParams; return [q, await loadCart()]; }`,
            filename: CART_PAGE,
        },
        /** A type-only import never calls anything. */
        `import type { getMe } from "#/lib/data";
         export default function Page() { return null; }`,
    ],
    invalid: [
        {
            code: `import { getProductAlerts } from "#/lib/data";
                   export default async function AlertsPage() { const alerts = await getProductAlerts(1); return alerts; }`,
            errors: [{ messageId: "personal", data: { name: "getProductAlerts" } }],
        },
        {
            /** Everything in the account data module is personal. */
            code: `import { getAccountOrders, getOrderTabCounts } from "#/lib/account-data";
                   export default async function OrdersPage() { return Promise.all([getOrderTabCounts(), getAccountOrders("all", 1)]); }`,
            errors: [{ messageId: "personal" }, { messageId: "personal" }],
        },
        {
            /** Metadata resolves outside every hole too. */
            code: `import { getAccountOrder } from "#/lib/account-data";
                   export async function generateMetadata({ params }) { return { title: (await getAccountOrder(1)).number }; }
                   export default function Page() { return null; }`,
            errors: [{ messageId: "personal", data: { name: "getAccountOrder" } }],
        },
        {
            code: `import { cookies } from "next/headers";
                   export default async function Page() { return (await cookies()).get("x"); }`,
            errors: [{ messageId: "personal", data: { name: "cookies" } }],
        },
        {
            code: "export default async function LoginPage({ params, searchParams }) { const [{ locale }, query] = await Promise.all([params, searchParams]); return query; }",
            errors: [{ messageId: "searchParams" }],
        },
        {
            code: "export default async function Page(props) { const q = await props.searchParams; return q; }",
            errors: [{ messageId: "searchParams" }],
        },
        {
            /** An aliased import is still the personal loader. */
            code: `import { getMe as me } from "#/lib/data";
                   export default async function Page() { return me(); }`,
            errors: [{ messageId: "personal", data: { name: "me" } }],
        },
    ],
});
