import rule from "../rules/no-raw-internal-path.js";

import { ruleTester } from "./helpers.js";

const raw = [{ messageId: "raw" }];

ruleTester.run("no-raw-internal-path", rule, {
    valid: [
        "<Link href={routes.coupons.list.generate()} />",
        "<Link href={routes.coupons.detail.generate({ id })}>x</Link>",
        '<a href="https://raayti.ir/help">x</a>',
        '<a href="mailto:hi@raayti.ir">x</a>',
        '<a href="tel:+98210000">x</a>',
        '<a href="#main">x</a>',
        '<Link href="?sheets=x~1" />',
        '<a href="//cdn.example.com/x.png">x</a>',
        '<a href="/api/exports/1/download" download>x</a>',
        "<a href={`${shopOrigin}/product/${slug}`}>x</a>",
        "<a href={`https://${host}/x`}>x</a>",
        "<a href={href}>x</a>",
        '<Image src="/logo.svg" />',
        "router.push(routes.orders.detail.generate({ id }));",
        "router.back();",
        'list.push("/orders");',
        'history.replace("/x");',
        "redirect(routes.login.generate());",
        'fetch("/orders");',
        'const nav = [{ label: "x", href: routes.dashboard.generate() }];',
        'const x = { path: "/orders" };',
        'revalidatePath(routes.products.list.generate(), "page");',
        "<Link href={{ pathname: routes.search.generate(), query: { q } }} />",
    ],
    invalid: [
        { code: '<Link href="/coupons" />', errors: raw },
        { code: '<Link href={"/coupons"} />', errors: raw },
        { code: "<Link href={`/coupons/${id}`} />", errors: raw },
        { code: '<a href="/">home</a>', errors: raw },
        { code: '<Link href={ok ? "/orders" : "/returns"} />', errors: [{ messageId: "raw" }, { messageId: "raw" }] },
        { code: '<Link href={href ?? "/orders"} />', errors: raw },
        { code: '<Link href={"/orders/" + id} />', errors: raw },
        { code: '<Link href={"/orders" as never} />', errors: raw },
        { code: '<Link href={{ pathname: "/search", query: { q } }} />', errors: raw },
        { code: 'router.push("/orders");', errors: raw },
        { code: "router.replace(`/orders/${id}`);", errors: raw },
        { code: 'this.router.prefetch("/orders");', errors: raw },
        { code: 'appRouter.push("/x");', errors: raw },
        { code: 'redirect("/login");', errors: raw },
        { code: "permanentRedirect(`/pages/${slug}`);", errors: raw },
        { code: 'revalidatePath("/products", "page");', errors: raw },
        { code: 'redirect({ href: "/login", locale });', errors: raw },
        { code: 'const nav = [{ label: "x", href: "/dashboard" }];', errors: raw },
        { code: 'const item = { "href": `/orders/${id}` };', errors: raw },
    ],
});
