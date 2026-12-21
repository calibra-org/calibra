import { match, rank, terms } from "@raayti/shared/fuzzy";
import type { PaletteMemory, Remembered } from "@raayti/shared/palette-memory";

import { lifecycleActionFor, type ShopActionRequest, type ShopTarget } from "#/components/shop/ShopActionDialogs";
import {
    Command as CommandIcon,
    FilePlus,
    Gauge,
    HeartPulse,
    Inbox,
    Layers,
    LayoutDashboard,
    LifeBuoy,
    Plus,
    Power,
    Receipt,
    Server,
    Settings2,
    Store,
    TriangleAlert,
    Users,
    type LucideIcon,
    UserCheck,
    Wallet,
    Wrench,
} from "#/icons";
import { routes } from "#/lib/routes";

/** Palette headings, in display order. */
export const COMMAND_GROUPS = ["recent", "actions", "shops", "shopActions"] as const;
export type CommandGroup = (typeof COMMAND_GROUPS)[number];

/** What the console palette keeps among its recents. */
export type RememberedKind = "action" | "shop";
export type ConsoleRemembered = Remembered<RememberedKind>;
export type ConsoleMemory = PaletteMemory<RememberedKind>;

/** One palette row. */
export interface Command {
    /** Stable across sessions — frecency and recents are keyed by it (minus a `recent:` prefix). */
    id: string;
    title: string;
    /** Other names that find it without being shown (English name, slug, synonyms). */
    alt?: readonly string[];
    group: CommandGroup;
    icon?: LucideIcon;
    /** Secondary line — a shop's slug (rendered monospace). */
    subtitle?: string;
    /** The title is user content (a shop name) — isolated so its own direction wins. */
    own?: boolean;
    /** Recorded among the recents when run. */
    remember?: ConsoleRemembered;
    perform: () => void;
    /** Matched title positions (set by the ranking). */
    marks?: readonly number[];
}

/** Translator for the `Command` namespace plus the lifecycle menu labels. */
export interface CommandLabels {
    command: (key: string) => string;
    lifecycle: (key: string) => string;
}

/** Everything a command needs at run time. */
export interface CommandTools {
    labels: CommandLabels;
    navigate: (href: string) => void;
    /** Opens a reason dialog — lifecycle and impersonation never fire straight from the palette (C10). */
    requestAction: (request: ShopActionRequest) => void;
    openShortcuts: () => void;
}

/** Shops listed with an empty query, and the first N matched shops that get per-shop actions. */
export const SHOP_LIMIT = 7;
export const SHOP_ACTION_LIMIT = 4;
const RECENT_LIMIT = 5;

/** Recents / frecency are keyed by the base command, not the `recent:` alias it was listed under. */
export const baseId = (id: string) => id.replace(/^recent:/, "");

/** Quick navigation + create actions. English names double as alt names so they match in both locales. */
export function actionCommands({ labels, navigate, openShortcuts }: CommandTools): Command[] {
    const t = labels.command;
    const go = (id: string, title: string, icon: LucideIcon, href: string, alt: string[]): Command => ({
        id: `action:${id}`,
        title,
        alt,
        group: "actions",
        icon,
        remember: { kind: "action", id: `action:${id}`, title },
        perform: () => navigate(href),
    });
    return [
        go("overview", t("goOverview"), LayoutDashboard, routes.overview.generate(), ["overview", "dashboard", "home"]),
        go("shops", t("goShops"), Store, routes.tenants.list.generate(), ["shops", "tenants", "stores"]),
        go("billing", t("goBilling"), Receipt, routes.billing.overview.generate(), ["billing", "invoices"]),
        go(
            "overdue",
            t("goOverdue"),
            TriangleAlert,
            routes.billing.overview.generate(undefined, { tab: "invoices", itab: "overdue" }),
            ["overdue invoices", "unpaid"],
        ),
        go("leads", t("goLeads"), Inbox, routes.leads.generate(), ["leads", "sign ups", "phone numbers", "marketing"]),
        go("support", t("goSupport"), LifeBuoy, routes.support.inbox.generate(), [
            "support",
            "tickets",
            "inbox",
            "پشتیبانی",
            "تیکت",
        ]),
        go("accounts", t("goAccounts"), Users, routes.accounts.generate(), ["accounts", "members", "staff", "users", "people"]),
        go("plans", t("goPlans"), Layers, routes.plans.generate(), ["plans", "pricing"]),
        go("infrastructure", t("goInfrastructure"), Server, routes.infrastructure.generate(), [
            "infrastructure",
            "server",
            "containers",
            "database",
            "postgres",
            "redis",
            "queues",
            "backups",
            "disk",
        ]),
        go("usage", t("goUsage"), Gauge, routes.infrastructure.generate(undefined, { tab: "shops" }), [
            "usage",
            "resource usage",
            "shops by usage",
            "storage per shop",
            "heaviest shop",
        ]),
        go("settings", t("billingSettings"), Settings2, routes.settings.generate(), ["settings", "billing", "seller", "bank"]),
        go("provision", t("provision"), Plus, routes.tenants.create.generate(), ["provision", "new shop", "create shop"]),
        {
            id: "action:shortcuts",
            title: t("shortcuts"),
            alt: ["keyboard shortcuts", "cheatsheet", "help", "?"],
            group: "actions",
            icon: CommandIcon,
            perform: openShortcuts,
        },
    ];
}

/** A shop row: opens the shop. */
export function shopCommand(tools: CommandTools, shop: { id: number; name: string; slug: string }): Command {
    return {
        id: `shop:${shop.id}`,
        title: shop.name,
        alt: [shop.slug],
        group: "shops",
        icon: Store,
        subtitle: shop.slug,
        own: true,
        remember: { kind: "shop", id: `shop:${shop.id}`, title: shop.name, subtitle: shop.slug },
        perform: () => tools.navigate(routes.tenants.detail.generate({ id: shop.id })),
    };
}

/** Per-shop operator actions: reason dialogs for lifecycle + impersonation, jumps for billing + health. */
export function shopActionCommands(tools: CommandTools, shop: ShopTarget): Command[] {
    const t = tools.labels.command;
    const tl = tools.labels.lifecycle;
    const statusAction = lifecycleActionFor(shop.status);
    const row = (id: string, label: string, icon: LucideIcon, alt: string[], perform: () => void): Command => ({
        id: `${id}:${shop.id}`,
        title: `${label} · ${shop.name}`,
        alt: [...alt, shop.slug],
        group: "shopActions",
        icon,
        perform,
    });
    return [
        row("impersonate", t("impersonate"), UserCheck, ["impersonate", "login as"], () =>
            tools.requestAction({ action: "impersonate", shop }),
        ),
        row("status", tl(`menu_${statusAction}`), Power, ["suspend", "restore", "unarchive", "status"], () =>
            tools.requestAction({ action: statusAction, shop }),
        ),
        row("pay", t("recordPayment"), Wallet, ["payment", "pay", "record"], () =>
            tools.navigate(routes.tenants.detail.generate({ id: shop.id }, { tab: "billing", do: "pay" })),
        ),
        row("invoice", t("newInvoice"), FilePlus, ["invoice", "new", "bill"], () =>
            tools.navigate(routes.tenants.detail.generate({ id: shop.id }, { tab: "billing", do: "invoice" })),
        ),
        row("health", t("health"), HeartPulse, ["health", "score"], () =>
            tools.navigate(routes.tenants.detail.generate({ id: shop.id }, { tab: "health" })),
        ),
        row("usage", t("usage"), Gauge, ["usage", "resources", "storage", "requests"], () =>
            tools.navigate(routes.tenants.detail.generate({ id: shop.id }, { tab: "usage" })),
        ),
        ...(shop.status === "active"
            ? [
                  row("maintenance", tl("menu_maintenance"), Wrench, ["maintenance"], () =>
                      tools.requestAction({ action: "maintenance", shop }),
                  ),
              ]
            : []),
    ];
}

/** A remembered thing as a "recent" row, or `null` when its command no longer exists. */
function fromRemembered(tools: CommandTools, entry: ConsoleRemembered, actions: Map<string, Command>): Command | null {
    if (entry.kind === "shop") {
        const id = Number(entry.id.replace(/^shop:/, ""));
        if (!Number.isFinite(id)) return null;
        const shop = shopCommand(tools, { id, name: entry.title, slug: entry.subtitle ?? "" });
        return { ...shop, id: `recent:${shop.id}`, group: "recent" };
    }
    const action = actions.get(entry.id);
    return action === undefined ? null : { ...action, id: `recent:${action.id}`, group: "recent" };
}

/** Stable sort by frecency: server order stays the tie-break. */
function byBoost<T extends { id: string }>(items: readonly T[], boost: (id: string) => number): T[] {
    return items
        .map((item, order) => ({ item, order, score: boost(item.id) }))
        .toSorted((a, b) => b.score - a.score || a.order - b.order)
        .map(({ item }) => item);
}

export interface RootInput {
    tools: CommandTools;
    query: string;
    /** Shops the server matched for the query (or the first page for an empty query). */
    shops: readonly ShopTarget[];
    memory: ConsoleMemory;
    boost: (id: string) => number;
}

/**
 * The root page's rows, ranked. An empty query lists recents, then every action, then the first
 * shops. A query fuzzy-ranks the actions (lifted by frecency), lists the server-matched shops (ordered
 * by frecency, server order breaking ties) with their matched letters marked, and offers per-shop
 * actions for the first few matches.
 */
export function rootCommands({ tools, query, shops, memory, boost }: RootInput): Command[] {
    const actions = actionCommands(tools);
    const q = query.trim();

    if (q.length === 0) {
        const byId = new Map(actions.map((c) => [c.id, c]));
        const recent = memory.recent
            .map((entry) => fromRemembered(tools, entry, byId))
            .filter((c): c is Command => c !== null)
            .slice(0, RECENT_LIMIT);
        const shopRows = shops.slice(0, SHOP_LIMIT).map((shop) => shopCommand(tools, shop));
        return [...recent, ...actions, ...shopRows];
    }

    const words = terms(q);
    const rankedActions = rank(actions, q, (c) => boost(c.id)).map((r) => ({ ...r.item, marks: r.match.marks }));
    const shopRows = byBoost(
        shops.slice(0, SHOP_LIMIT).map((shop) => shopCommand(tools, shop)),
        boost,
    ).map((c) => ({ ...c, marks: match(c, words)?.marks }));
    const shopActions = shops.slice(0, SHOP_ACTION_LIMIT).flatMap((shop) => shopActionCommands(tools, shop));
    return [...rankedActions, ...shopRows, ...byBoost(shopActions, boost)];
}
