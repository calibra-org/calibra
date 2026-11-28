import type { ReactNode } from "react";

import type { Remembered } from "./memory";

/** Palette headings, in display order. */
export const COMMAND_GROUPS = ["recent", "actions", "pages", "orders", "products", "customers", "steps"] as const;
export type CommandGroup = (typeof COMMAND_GROUPS)[number];

/** What a running command can reach. */
export interface RunContext {
    navigate: (href: string) => void;
    /** Opens a palette page on top of the current one (an entity's steps). */
    push: (page: CommandPage) => void;
    close: () => void;
}

/** One palette row. */
export interface Command {
    /** Stable across sessions — frecency and recents are keyed by it. */
    id: string;
    title: string;
    /** Other names that find it without being shown (English name, SKU, email, path). */
    alt?: readonly string[];
    group: CommandGroup;
    icon?: ReactNode;
    subtitle?: ReactNode;
    shortcut?: readonly string[];
    /** The title is user content (a name) — isolated so its own direction wins. */
    own?: boolean;
    /** Runs it. A promise keeps the row busy; the palette closes afterwards unless it resolves `"stay"`. */
    perform?: (ctx: RunContext) => void | Promise<void | "stay">;
    /** Opens a page of its own (an entity's steps) instead of running. */
    page?: () => CommandPage;
    /** Recorded among the recents when run from the root. */
    remember?: Remembered;
    /** Matched title positions (set by the ranking). */
    marks?: readonly number[];
}

/** A page's rows for a query. */
export interface PageRows {
    commands: Command[];
    /** Groups still loading, with how many placeholder rows each. */
    pending?: Partial<Record<CommandGroup, number>>;
    error?: boolean;
    retry?: () => void;
}

/** A page of the palette: the root, or an entity's steps. */
export interface CommandPage {
    id: string;
    /** Its crumb. */
    title: string;
    placeholder?: string;
    /** Rows for the query — a hook, called by the page's own keyed component, so it may use queries. */
    useRows: (query: string) => PageRows;
    /** Rows already come ranked (the root ranks internally); otherwise the menu fuzzy-ranks them. */
    ranked?: boolean;
}
