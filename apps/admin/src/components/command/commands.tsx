"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { rank } from "@raayti/shared/fuzzy";
import type { Locale } from "@raayti/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { ANALYTICS_REPORTS, NAV_FOOTER, NAV_GROUPS, NAV_TOP, type NavLink } from "#/components/nav/nav-config";
import { toast } from "#/components/ui/toast";
import {
    BadgePercent,
    BarChart3,
    Copy,
    Download,
    Eye,
    FileText,
    History,
    Languages,
    LifeBuoy,
    Mail,
    MessageCirclePlus,
    Package,
    PackagePlus,
    PenLine,
    Plus,
    ReceiptText,
    Upload,
    User,
    UserPlus,
    Users,
} from "#/icons";
import { toAdminCustomer } from "#/lib/adapters/customers";
import { type SdkAdminOrderListRow, toAdminOrderListRow } from "#/lib/adapters/orders";
import { toAdminProduct } from "#/lib/adapters/products";
import { useMoney } from "#/lib/currency/provider";
import {
    type CustomerIdentity,
    customerRecordIdentity,
    orderCustomerIdentity,
    resolveCustomerDisplay,
} from "#/lib/customer-display";
import { getPathname, usePathname, useRouter } from "#/lib/i18n/navigation";
import { useDuplicateProduct } from "#/lib/products/mutations";
import { apiGet } from "#/lib/queries/api-client";
import { useResendConfirmation } from "#/lib/queries/orders";
import { accountRoutes, routes } from "#/lib/routes";
import { type Capability, isAllowed } from "#/lib/shop/capabilities";
import { useShop } from "#/lib/shop/shop-context";
import { refFromPath, type SupportEntry } from "#/lib/support/entry";
import type { AdminCustomer, AdminOrder, AdminProduct } from "#/lib/types";
import { newCustomerSheet } from "#/views/customers/list/new-customer-sheet-definition";
import { orderPreviewSheet } from "#/views/orders/list/order-preview-sheet-definition";
import { orderPdfEntry } from "#/views/orders/pdf/handle";
import { useOpenNewTicket } from "#/views/support/new/use-open-new-ticket";

import type { PaletteMemory, Remembered } from "./memory";
import type { Command, CommandPage, PageRows } from "./types";

type Schemas = AdminSchemas["schemas"];
type Translator = ReturnType<typeof useTranslations<"Command">>;

/**
 * Everything a command needs at run time. Referentially stable for a locale: every command, ranking
 * and row memo downstream keys on it, so a navigation or a `?sheets=` change must not rebuild it.
 */
export interface Tools {
    t: Translator;
    locale: Locale;
    navigate: (href: string) => void;
    /** Full-navigation href of the current page in the other locale (for the language switch). */
    otherLocaleHref: () => string;
    openOrderSheet: (id: number) => void;
    openCustomerCreateSheet: () => void;
    /** Opens the global «تیکت جدید» sheet (`docs/support.md` §2). */
    openNewTicket: (entry: SupportEntry) => void;
    /** The record the current page shows, for «گزارش مشکل در این صفحه». */
    currentRecord: () => SupportEntry["ref"];
    resendConfirmation: (orderId: number) => Promise<unknown>;
    duplicateProduct: (productId: number) => Promise<number>;
    formatMoney: (minor: number) => string;
    orderStatus: (status: string) => string;
    /** The shared customer display name (name → recipient → phone → email → «مشتری بدون نام»). */
    customerName: (identity: CustomerIdentity) => string;
    /** Toasts the generic "that didn't work" message for a failed command. */
    failed: () => void;
    /** Whether the member's role holds a capability (gated pages never appear as commands). */
    can: (capability: Capability) => boolean;
}

export function useMakeTools(): Tools {
    const t = useTranslations("Command");
    const statusT = useTranslations("OrderStatus");
    const customerNameT = useTranslations("Common.customerName");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const { shop, capabilities } = useShop();
    const pathname = usePathname();
    /** Read at run time, so a navigation doesn't rebuild every command. */
    const pathnameRef = useRef(pathname);
    useLayoutEffect(() => {
        pathnameRef.current = pathname;
    });
    const money = useMoney();
    const openOrderSheet = orderPreviewSheet.useSheet().open;
    const openCustomerCreateSheet = newCustomerSheet.useSheet().open;
    const openNewTicket = useOpenNewTicket();
    const resendAsync = useResendConfirmation().mutateAsync;
    const duplicateAsync = useDuplicateProduct().mutateAsync;
    return useMemo<Tools>(
        () => ({
            t,
            locale,
            navigate: (href) => router.push(href as never),
            otherLocaleHref: () => getPathname({ href: pathnameRef.current, locale: locale === "fa" ? "en" : "fa", shop }),
            openOrderSheet: (id) => openOrderSheet({ id }),
            openCustomerCreateSheet: () => openCustomerCreateSheet({}),
            openNewTicket: (entry) => openNewTicket(entry),
            currentRecord: () => refFromPath(pathnameRef.current),
            resendConfirmation: (id) => resendAsync({ id }),
            duplicateProduct: async (id) => (await duplicateAsync({ id })).data.id,
            formatMoney: (minor) => money.format(minor),
            orderStatus: (status) => statusT(status as never),
            customerName: (identity) =>
                resolveCustomerDisplay(identity, locale, { guest: customerNameT("guest"), unnamed: customerNameT("unnamed") })
                    .text,
            failed: () => toast.add({ title: t("failed"), timeout: 4000, data: { tone: "error" } }),
            can: (capability) => isAllowed(capabilities, capability),
        }),
        [
            t,
            statusT,
            customerNameT,
            locale,
            router,
            shop,
            capabilities,
            openOrderSheet,
            openCustomerCreateSheet,
            openNewTicket,
            resendAsync,
            duplicateAsync,
            money,
        ],
    );
}

/**
 * Every page the sidebar reaches, plus every analytics report, as "go to" commands (spec §6.11.9).
 * The subtitle is the row's group (or «تحلیل و گزارش» for a report), and the title is the palette
 * label when the nav label is too short out of context. Paths double as English alt names.
 */
function pageCommands(tools: Tools, navT: ReturnType<typeof useTranslations<"Nav">>): Command[] {
    const label = (key: string) => navT(key as never);
    const make = (link: Pick<NavLink, "href" | "labelKey" | "paletteLabelKey">, section: string, icon: ReactNode): Command => {
        const title = label(link.paletteLabelKey ?? link.labelKey);
        const id = `page:${link.href}`;
        return {
            id,
            title,
            alt: [link.href.replaceAll("/", " ").trim(), section, label(link.labelKey)],
            group: "pages" as const,
            icon,
            subtitle: section,
            remember: { kind: "page" as const, id, title },
            perform: (ctx) => ctx.navigate(link.href),
        };
    };
    const analytics = label("analytics");
    return [
        ...NAV_TOP.filter((link) => link.id !== "analytics").map((link) => make(link, label(link.labelKey), <link.icon />)),
        ...ANALYTICS_REPORTS.map((report) => make(report, analytics, <BarChart3 />)),
        ...NAV_GROUPS.flatMap((group) =>
            group.children
                .filter((child) => child.capability === undefined || tools.can(child.capability))
                .map((child) => make(child, label(group.labelKey), <group.icon />)),
        ),
        ...NAV_FOOTER.map((link) => make(link, label(link.labelKey), <link.icon />)),
    ];
}

/** Create / jump actions. "New customer" opens the stacked create sheet in place. */
function actionCommands(tools: Tools): Command[] {
    const { t } = tools;
    const make = (id: string, title: string, icon: React.ReactNode, href: string, alt: string[], subtitle?: string): Command => ({
        id: `action:${id}`,
        title,
        alt,
        group: "actions",
        icon,
        subtitle,
        remember: { kind: "action", id: `action:${id}`, title },
        perform: (ctx) => ctx.navigate(href),
    });
    return [
        make("new-product", t("actions.newProduct"), <PackagePlus />, routes.products.create.generate(), [
            "new product",
            "add product",
        ]),
        make(
            "new-order",
            t("actions.newOrder"),
            <Plus />,
            routes.orders.create.generate(),
            ["new order", "create order"],
            t("actions.newOrderHint"),
        ),
        ...(tools.can("sales_invoices.manage")
            ? [
                  make(
                      "new-sales-invoice",
                      t("actions.newSalesInvoice"),
                      <ReceiptText />,
                      routes.salesInvoices.create.generate(),
                      ["invoice", "new invoice", "proforma", "payment link", "پیش‌فاکتور", "لینک پرداخت"],
                      t("actions.newSalesInvoiceHint"),
                  ),
              ]
            : []),
        {
            id: "action:new-customer",
            title: t("actions.newCustomer"),
            alt: ["new customer", "add customer"],
            group: "actions",
            icon: <UserPlus />,
            remember: { kind: "action", id: "action:new-customer", title: t("actions.newCustomer") },
            perform: () => tools.openCustomerCreateSheet(),
        },
        make("new-coupon", t("actions.newCoupon"), <BadgePercent />, routes.coupons.create.generate(), [
            "new coupon",
            "discount",
        ]),
        make("new-post", t("actions.newPost"), <PenLine />, routes.posts.create.generate(), [
            "post",
            "blog",
            "نوشته",
            "مقاله",
            "مجله",
        ]),
        {
            id: "action:new-ticket",
            title: t("actions.newTicket"),
            alt: ["support", "ticket", "help", "پشتیبانی", "تیکت", "کمک", "مشکل"],
            group: "actions",
            icon: <MessageCirclePlus />,
            remember: { kind: "action", id: "action:new-ticket", title: t("actions.newTicket") },
            perform: () => tools.openNewTicket({}),
        },
        make("my-tickets", t("actions.myTickets"), <LifeBuoy />, routes.support.list.generate(), [
            "support",
            "tickets",
            "پشتیبانی",
            "تیکت",
        ]),
        {
            id: "action:report-page",
            title: t("actions.reportPage"),
            alt: ["report", "bug", "problem", "گزارش", "خطا", "مشکل"],
            group: "actions",
            icon: <LifeBuoy />,
            perform: () => tools.openNewTicket({ ref: tools.currentRecord() }),
        },
        make("profile", t("actions.profile"), <User />, accountRoutes.account.generate(), ["profile", "account", "password"]),
        make("import-products", t("actions.importProducts"), <Upload />, routes.products.import.generate(), ["import", "csv"]),
        make("export-products", t("actions.exportProducts"), <Download />, routes.products.export.generate(), ["export", "csv"]),
        {
            id: "action:switch-locale",
            title: t("actions.switchLocale"),
            alt: ["language", "english", "persian", "farsi", "زبان"],
            group: "actions",
            icon: <Languages />,
            perform: () => {
                window.location.assign(tools.otherLocaleHref());
            },
        },
    ];
}

/** `value` once it has stayed unchanged for `delayMs` — keeps live search to one request per pause. */
function useDebounced<T>(value: T, delayMs: number): T {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        const timer = setTimeout(() => setSettled(value), delayMs);
        return () => clearTimeout(timer);
    }, [value, delayMs]);
    return settled;
}

const ENTITY_LIMIT = 5;

/**
 * Module-level `select`s: TanStack Query memoises a select's result only while the function keeps
 * its identity, so inline arrows would remap (and re-render every result row) on each render.
 */
const selectOrders = (payload: { data: SdkAdminOrderListRow[] }) => (payload.data ?? []).map(toAdminOrderListRow);
const selectProducts = (payload: { data: Schemas["AdminProduct"][] }) => (payload.data ?? []).map(toAdminProduct);
const selectCustomers = (payload: { data: Schemas["AdminCustomer"][] }) => (payload.data ?? []).map(toAdminCustomer);
const NO_ORDERS: AdminOrder[] = [];
const NO_PRODUCTS: AdminProduct[] = [];
const NO_CUSTOMERS: AdminCustomer[] = [];

interface EntitySearch {
    orders: AdminOrder[];
    products: AdminProduct[];
    customers: AdminCustomer[];
    pending: { orders: boolean; products: boolean; customers: boolean };
    error: boolean;
    retry: () => void;
}

/**
 * Live search over orders, products and customers — each list endpoint's `q`, five rows apiece.
 * Debounced 200ms; idle below two characters (a bare digit still searches, for order numbers).
 */
function useEntitySearch(query: string, locale: Locale): EntitySearch {
    const trimmed = query.trim();
    const settled = useDebounced(trimmed, 200);
    const enabled = settled.length >= 2 || /^#?\d+$/.test(settled);
    const q = settled.replace(/^#/, "");
    const waiting = trimmed !== settled;

    const orders = useQuery({
        queryKey: ["admin", "command", "orders", { locale, q }],
        queryFn: () => apiGet<{ data: SdkAdminOrderListRow[] }>("orders", { locale, query: { q, limit: ENTITY_LIMIT } }),
        select: selectOrders,
        enabled,
        staleTime: 15_000,
    });
    const products = useQuery({
        queryKey: ["admin", "command", "products", { locale, q }],
        queryFn: () => apiGet<{ data: Schemas["AdminProduct"][] }>("products", { locale, query: { q, limit: ENTITY_LIMIT } }),
        select: selectProducts,
        enabled,
        staleTime: 15_000,
    });
    const customers = useQuery({
        queryKey: ["admin", "command", "customers", { locale, q }],
        queryFn: () =>
            apiGet<{ data: Schemas["AdminCustomer"][] }>("customers", {
                locale,
                query: { q, limit: ENTITY_LIMIT, include_stats: false },
            }),
        select: selectCustomers,
        enabled,
        staleTime: 15_000,
    });

    const active = trimmed.length >= 2 || /^#?\d+$/.test(trimmed);
    return {
        orders: enabled ? (orders.data ?? NO_ORDERS) : NO_ORDERS,
        products: enabled ? (products.data ?? NO_PRODUCTS) : NO_PRODUCTS,
        customers: enabled ? (customers.data ?? NO_CUSTOMERS) : NO_CUSTOMERS,
        pending: {
            orders: active && (waiting || orders.isFetching),
            products: active && (waiting || products.isFetching),
            customers: active && (waiting || customers.isFetching),
        },
        error: enabled && (orders.isError || products.isError || customers.isError),
        retry: () => {
            void orders.refetch();
            void products.refetch();
            void customers.refetch();
        },
    };
}

function productName(p: AdminProduct, locale: Locale): string {
    return p.name[locale] || p.name.fa || p.name.en || p.sku || `#${p.id}`;
}

/** An order row: drills into its steps (preview, open, invoice, resend). */
function orderCommand(tools: Tools, order: { id: number; number: number; customer: string; subtitle?: string }): Command {
    const title = tools.t("entities.order", { number: order.number });
    return {
        id: `order:${order.id}`,
        title: order.customer.length > 0 ? `${title} · ${order.customer}` : title,
        alt: [String(order.number)],
        group: "orders",
        icon: <ReceiptText />,
        subtitle: order.subtitle,
        own: true,
        remember: { kind: "order", id: `order:${order.id}`, title: `${title} · ${order.customer}`, subtitle: order.subtitle },
        page: () => orderPage(tools, order.id, title),
    };
}

function orderPage(tools: Tools, id: number, title: string): CommandPage {
    const { t } = tools;
    return {
        id: `order:${id}`,
        title,
        placeholder: t("placeholders.steps"),
        useRows: () => ({
            commands: [
                {
                    id: `order:${id}:preview`,
                    title: t("steps.previewOrder"),
                    group: "steps",
                    icon: <Eye />,
                    perform: () => tools.openOrderSheet(Number(id)),
                },
                {
                    id: `order:${id}:open`,
                    title: t("steps.openOrder"),
                    group: "steps",
                    icon: <ReceiptText />,
                    perform: (ctx) => ctx.navigate(routes.orders.detail.generate({ id })),
                },
                {
                    id: `order:${id}:invoice`,
                    title: t("steps.printInvoice"),
                    group: "steps",
                    icon: <FileText />,
                    perform: (ctx) =>
                        ctx.navigate(
                            routes.orders.detail.generate(
                                { id },
                                { sheets: [orderPdfEntry({ ids: [Number(id)], document: "invoice" })] },
                            ),
                        ),
                },
                {
                    id: `order:${id}:resend`,
                    title: t("steps.resendConfirmation"),
                    group: "steps",
                    icon: <Mail />,
                    perform: async () => {
                        await tools.resendConfirmation(id);
                        toast.add({ title: t("steps.resendQueued"), timeout: 3000, data: { tone: "success" } });
                    },
                },
            ],
        }),
    };
}

function productCommand(tools: Tools, product: { id: number; name: string; sku: string }): Command {
    return {
        id: `product:${product.id}`,
        title: product.name,
        alt: product.sku.length > 0 ? [product.sku] : [],
        group: "products",
        icon: <Package />,
        subtitle: product.sku.length > 0 ? product.sku : undefined,
        own: true,
        remember: { kind: "product", id: `product:${product.id}`, title: product.name, subtitle: product.sku },
        page: () => productPage(tools, product.id, product.name),
    };
}

function productPage(tools: Tools, id: number, title: string): CommandPage {
    const { t } = tools;
    return {
        id: `product:${id}`,
        title,
        placeholder: t("placeholders.steps"),
        useRows: () => ({
            commands: [
                {
                    id: `product:${id}:open`,
                    title: t("steps.openProduct"),
                    group: "steps",
                    icon: <Package />,
                    perform: (ctx) => ctx.navigate(routes.products.detail.generate({ id })),
                },
                {
                    id: `product:${id}:duplicate`,
                    title: t("steps.duplicateProduct"),
                    group: "steps",
                    icon: <Copy />,
                    perform: async (ctx) => {
                        const newId = await tools.duplicateProduct(id);
                        toast.add({ title: t("steps.duplicated"), timeout: 3000, data: { tone: "success" } });
                        ctx.navigate(routes.products.detail.generate({ id: newId }));
                    },
                },
            ],
        }),
    };
}

function customerCommand(tools: Tools, customer: { id: number; name: string; email: string }): Command {
    return {
        id: `customer:${customer.id}`,
        title: customer.name,
        alt: [customer.email],
        group: "customers",
        icon: <User />,
        subtitle: customer.email,
        own: true,
        remember: { kind: "customer", id: `customer:${customer.id}`, title: customer.name, subtitle: customer.email },
        page: () => customerPage(tools, customer.id, customer.name, customer.email),
    };
}

function customerPage(tools: Tools, id: number, title: string, email: string): CommandPage {
    const { t } = tools;
    return {
        id: `customer:${id}`,
        title,
        placeholder: t("placeholders.steps"),
        useRows: () => ({
            commands: [
                {
                    id: `customer:${id}:open`,
                    title: t("steps.openCustomer"),
                    group: "steps",
                    icon: <Users />,
                    perform: (ctx) => ctx.navigate(routes.customers.detail.generate({ id })),
                },
                ...(email.length > 0
                    ? [
                          {
                              id: `customer:${id}:copy-email`,
                              title: t("steps.copyEmail"),
                              subtitle: email,
                              group: "steps" as const,
                              icon: <Copy />,
                              perform: async () => {
                                  await navigator.clipboard.writeText(email);
                                  toast.add({ title: t("steps.copied"), timeout: 2000, data: { tone: "success" } });
                              },
                          },
                      ]
                    : []),
            ],
        }),
    };
}

/** Rebuilds a remembered entity as a live command (no request needed). */
function fromRemembered(tools: Tools, entry: Remembered, statics: Map<string, Command>): Command | null {
    const numericId = Number(entry.id.split(":")[1]);
    const base = { group: "recent" as const, icon: <History /> };
    if (entry.kind === "page" || entry.kind === "action") {
        const known = statics.get(entry.id);
        return known === undefined ? null : { ...known, ...base, id: `recent:${entry.id}`, icon: known.icon };
    }
    if (!Number.isFinite(numericId)) return null;
    if (entry.kind === "order") {
        const title = entry.title;
        return {
            ...base,
            id: `recent:${entry.id}`,
            title,
            subtitle: entry.subtitle,
            own: true,
            icon: <ReceiptText />,
            remember: entry,
            page: () => orderPage(tools, numericId, title),
        };
    }
    if (entry.kind === "product") {
        return {
            ...base,
            id: `recent:${entry.id}`,
            title: entry.title,
            subtitle: entry.subtitle,
            own: true,
            icon: <Package />,
            remember: entry,
            page: () => productPage(tools, numericId, entry.title),
        };
    }
    return {
        ...base,
        id: `recent:${entry.id}`,
        title: entry.title,
        subtitle: entry.subtitle,
        own: true,
        icon: <User />,
        remember: entry,
        page: () => customerPage(tools, numericId, entry.title, entry.subtitle ?? ""),
    };
}

const STATIC_LIMIT_WITH_QUERY = 6;
const RECENT_LIMIT = 6;

/**
 * The root page's rows. Empty query: recents, quick actions, every page. With a query: fuzzy-ranked
 * actions + pages (frecency-boosted), then the live order / product / customer matches in server order.
 */
export function useRootRows(tools: Tools, query: string, memory: PaletteMemory, boost: (id: string) => number): PageRows {
    const navT = useTranslations("Nav");
    const statics = useMemo(() => [...actionCommands(tools), ...pageCommands(tools, navT)], [tools, navT]);
    const staticById = useMemo(() => new Map(statics.map((c) => [c.id, c])), [statics]);
    const search = useEntitySearch(query, tools.locale);
    const q = query.trim();

    /**
     * Each stage is memoised on its own inputs, so the extra commits a keystroke causes (the debounce
     * settling, a fetch starting / landing) reuse the same command objects and the palette's row memo holds.
     */
    const recent = useMemo(
        () =>
            memory.recent
                .map((entry) => fromRemembered(tools, entry, staticById))
                .filter((c): c is Command => c !== null)
                .slice(0, RECENT_LIMIT),
        [memory, tools, staticById],
    );
    const rankedStatics = useMemo(() => {
        if (q.length === 0) return [];
        const ranked = rank(statics, q, (c) => boost(c.id));
        const byGroup = (group: Command["group"]) =>
            ranked
                .filter((r) => r.item.group === group)
                .slice(0, STATIC_LIMIT_WITH_QUERY)
                .map((r) => ({ ...r.item, marks: r.match.marks }));
        return [...byGroup("actions"), ...byGroup("pages")];
    }, [statics, q, boost]);
    const entities = useMemo(
        () => [
            ...search.orders.map((o) =>
                orderCommand(tools, {
                    id: o.id,
                    number: o.orderNumber,
                    customer: tools.customerName(orderCustomerIdentity(o)),
                    subtitle: `${tools.orderStatus(o.status)} · ${tools.formatMoney(o.grandTotal)}`,
                }),
            ),
            ...search.products.map((p) => productCommand(tools, { id: p.id, name: productName(p, tools.locale), sku: p.sku })),
            ...search.customers.map((c) =>
                customerCommand(tools, { id: c.id, name: tools.customerName(customerRecordIdentity(c)), email: c.email }),
            ),
        ],
        [tools, search.orders, search.products, search.customers],
    );
    const idleCommands = useMemo(() => [...recent, ...statics], [recent, statics]);
    const queryCommands = useMemo(() => [...rankedStatics, ...entities], [rankedStatics, entities]);
    const { orders: ordersPending, products: productsPending, customers: customersPending } = search.pending;
    const pending = useMemo(
        () => ({ orders: ordersPending ? 3 : 0, products: productsPending ? 3 : 0, customers: customersPending ? 2 : 0 }),
        [ordersPending, productsPending, customersPending],
    );

    if (q.length === 0) return { commands: idleCommands };

    return { commands: queryCommands, pending, error: search.error, retry: search.retry };
}
