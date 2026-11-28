"use client";

import type { AdminSchemas } from "@calibra/sdk";
import { rank } from "@calibra/shared/fuzzy";
import type { Locale } from "@calibra/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { NAV_GROUPS } from "#/components/Sidebar";
import { toast } from "#/components/ui/toast";
import {
    BadgePercent,
    Copy,
    Download,
    Eye,
    History,
    Languages,
    Mail,
    Package,
    PackagePlus,
    Plus,
    Printer,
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
import { getPathname, usePathname, useRouter } from "#/lib/i18n/navigation";
import { useDuplicateProduct } from "#/lib/products/mutations";
import { apiGet } from "#/lib/queries/api-client";
import { useResendConfirmation } from "#/lib/queries/orders";
import { NEW_ENTITY, type SheetController } from "#/lib/sheets";
import type { AdminCustomer, AdminOrder, AdminProduct } from "#/lib/types";
import { newCustomerSheet } from "#/views/customers/list/new-customer-sheet-definition";
import { orderPreviewSheet } from "#/views/orders/list/order-preview-sheet-definition";

import type { PaletteMemory, Remembered } from "./memory";
import type { Command, CommandPage, PageRows } from "./types";

type Schemas = AdminSchemas["schemas"];
type Translator = ReturnType<typeof useTranslations<"Command">>;

/** Everything a command needs at run time — built once per open palette from hooks. */
export interface Tools {
    t: Translator;
    locale: Locale;
    navigate: (href: string) => void;
    /** Full-navigation href of the current page in the other locale (for the language switch). */
    otherLocaleHref: string;
    orderSheet: SheetController;
    customerCreateSheet: SheetController;
    resendConfirmation: (orderId: number) => Promise<unknown>;
    duplicateProduct: (productId: number) => Promise<number>;
    formatMoney: (minor: number) => string;
    orderStatus: (status: string) => string;
    /** Toasts the generic "that didn't work" message for a failed command. */
    failed: () => void;
}

export function useMakeTools(): Tools {
    const t = useTranslations("Command");
    const statusT = useTranslations("OrderStatus");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const pathname = usePathname();
    const money = useMoney();
    const orderSheet = orderPreviewSheet.useSheet();
    const customerCreateSheet = newCustomerSheet.useSheet();
    const resend = useResendConfirmation();
    const duplicate = useDuplicateProduct();
    return {
        t,
        locale,
        navigate: (href) => router.push(href as never),
        otherLocaleHref: getPathname({ href: pathname, locale: locale === "fa" ? "en" : "fa" }),
        orderSheet,
        customerCreateSheet,
        resendConfirmation: (id) => resend.mutateAsync({ id }),
        duplicateProduct: async (id) => (await duplicate.mutateAsync({ id })).data.id,
        formatMoney: (minor) => money.format(minor),
        orderStatus: (status) => statusT(status as never),
        failed: () => toast.add({ title: t("failed"), timeout: 4000, data: { tone: "error" } }),
    };
}

/** Every page reachable from the sidebar, as "go to" commands. Paths double as English alt names. */
function pageCommands(tools: Tools, navT: ReturnType<typeof useTranslations<"Nav">>): Command[] {
    return NAV_GROUPS.flatMap((group) =>
        group.items.map(({ href, labelKey, icon: Icon }) => ({
            id: `page:${href}`,
            title: navT(labelKey as never),
            alt: [href.replaceAll("/", " ").trim(), navT(group.titleKey)],
            group: "pages" as const,
            icon: <Icon />,
            subtitle: navT(group.titleKey),
            remember: { kind: "page" as const, id: `page:${href}`, title: navT(labelKey as never) },
            perform: (ctx) => ctx.navigate(href),
        })),
    );
}

/** Create / jump actions. "New customer" opens the stacked create sheet in place. */
function actionCommands(tools: Tools): Command[] {
    const { t } = tools;
    const make = (id: string, title: string, icon: React.ReactNode, href: string, alt: string[]): Command => ({
        id: `action:${id}`,
        title,
        alt,
        group: "actions",
        icon,
        remember: { kind: "action", id: `action:${id}`, title },
        perform: (ctx) => ctx.navigate(href),
    });
    return [
        make("new-product", t("actions.newProduct"), <PackagePlus />, "/products/new", ["new product", "add product"]),
        make("new-order", t("actions.newOrder"), <Plus />, "/orders/new", ["new order", "create order"]),
        {
            id: "action:new-customer",
            title: t("actions.newCustomer"),
            alt: ["new customer", "add customer"],
            group: "actions",
            icon: <UserPlus />,
            remember: { kind: "action", id: "action:new-customer", title: t("actions.newCustomer") },
            perform: () => tools.customerCreateSheet.openRoot(NEW_ENTITY),
        },
        make("new-coupon", t("actions.newCoupon"), <BadgePercent />, "/coupons/new", ["new coupon", "discount"]),
        make("profile", t("actions.profile"), <User />, "/profile", ["profile", "account", "password"]),
        make("import-products", t("actions.importProducts"), <Upload />, "/products/import", ["import", "csv"]),
        make("export-products", t("actions.exportProducts"), <Download />, "/products/export", ["export", "csv"]),
        {
            id: "action:switch-locale",
            title: t("actions.switchLocale"),
            alt: ["language", "english", "persian", "farsi", "زبان"],
            group: "actions",
            icon: <Languages />,
            perform: () => {
                window.location.assign(tools.otherLocaleHref);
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
        select: (payload) => (payload.data ?? []).map(toAdminOrderListRow),
        enabled,
        staleTime: 15_000,
    });
    const products = useQuery({
        queryKey: ["admin", "command", "products", { locale, q }],
        queryFn: () => apiGet<{ data: Schemas["AdminProduct"][] }>("products", { locale, query: { q, limit: ENTITY_LIMIT } }),
        select: (payload) => (payload.data ?? []).map(toAdminProduct),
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
        select: (payload) => (payload.data ?? []).map(toAdminCustomer),
        enabled,
        staleTime: 15_000,
    });

    const active = trimmed.length >= 2 || /^#?\d+$/.test(trimmed);
    return {
        orders: enabled ? (orders.data ?? []) : [],
        products: enabled ? (products.data ?? []) : [],
        customers: enabled ? (customers.data ?? []) : [],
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

function customerName(c: Pick<AdminCustomer, "firstName" | "lastName" | "email" | "id">): string {
    const name = `${c.firstName} ${c.lastName}`.trim();
    return name.length > 0 ? name : c.email.length > 0 ? c.email : `#${c.id}`;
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
                    perform: () => tools.orderSheet.openRoot(String(id)),
                },
                {
                    id: `order:${id}:open`,
                    title: t("steps.openOrder"),
                    group: "steps",
                    icon: <ReceiptText />,
                    perform: (ctx) => ctx.navigate(`/orders/${id}`),
                },
                {
                    id: `order:${id}:invoice`,
                    title: t("steps.printInvoice"),
                    group: "steps",
                    icon: <Printer />,
                    perform: (ctx) => ctx.navigate(`/orders/${id}/invoice`),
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
                    perform: (ctx) => ctx.navigate(`/products/${id}`),
                },
                {
                    id: `product:${id}:duplicate`,
                    title: t("steps.duplicateProduct"),
                    group: "steps",
                    icon: <Copy />,
                    perform: async (ctx) => {
                        const newId = await tools.duplicateProduct(id);
                        toast.add({ title: t("steps.duplicated"), timeout: 3000, data: { tone: "success" } });
                        ctx.navigate(`/products/${newId}`);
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
                    perform: (ctx) => ctx.navigate(`/customers/${id}`),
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

    if (q.length === 0) {
        const recent = memory.recent
            .map((entry) => fromRemembered(tools, entry, staticById))
            .filter((c): c is Command => c !== null)
            .slice(0, RECENT_LIMIT);
        return { commands: [...recent, ...statics] };
    }

    const ranked = rank(statics, q, (c) => boost(c.id));
    const byGroup = (group: Command["group"]) =>
        ranked
            .filter((r) => r.item.group === group)
            .slice(0, STATIC_LIMIT_WITH_QUERY)
            .map((r) => ({ ...r.item, marks: r.match.marks }));

    const orders = search.orders.map((o) =>
        orderCommand(tools, {
            id: o.id,
            number: o.orderNumber,
            customer: o.customerName,
            subtitle: `${tools.orderStatus(o.status)} · ${tools.formatMoney(o.grandTotal)}`,
        }),
    );
    const products = search.products.map((p) =>
        productCommand(tools, { id: p.id, name: productName(p, tools.locale), sku: p.sku }),
    );
    const customers = search.customers.map((c) => customerCommand(tools, { id: c.id, name: customerName(c), email: c.email }));

    return {
        commands: [...byGroup("actions"), ...byGroup("pages"), ...orders, ...products, ...customers],
        pending: {
            orders: search.pending.orders ? 3 : 0,
            products: search.pending.products ? 3 : 0,
            customers: search.pending.customers ? 2 : 0,
        },
        error: search.error,
        retry: search.retry,
    };
}
