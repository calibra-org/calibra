"use client";

import { rank } from "@raayti/shared/fuzzy";
import { memo, useCallback, useDeferredValue, useMemo, useState } from "react";

import { EmptyIllustration } from "#/components/empty-state/illustrations";
import {
    CommandPalette,
    type CommandPaletteGroup,
    CommandPaletteHint,
    type CommandPaletteItem,
} from "#/components/ui/command-palette";

import { useMakeTools, useRootRows, type Tools } from "./commands";
import { boostOf, type PaletteMemory, readMemory, rememberRun } from "./memory";
import { COMMAND_GROUPS, type Command, type CommandPage, type RunContext } from "./types";

interface CommandMenuProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    userId: number | string;
    /** Bumped on every opening: the palette resets to a fresh root page. */
    session: number;
}

interface Frame {
    page: CommandPage | null;
    query: string;
}

/** Recents / frecency are keyed by the root command, not the "recent:" alias it was listed under. */
const baseId = (id: string) => id.replace(/^recent:/, "");

/**
 * The admin command palette (⌘K / Ctrl K): every page, quick actions, and live search over orders,
 * products and customers, fuzzy-ranked with frecency. Picking an entity opens its steps as a stacked
 * palette page (trail on top; Backspace / Escape step back). Stays mounted (Base UI needs a closed
 * root in place to animate the next open) and resets to a fresh root whenever `session` changes.
 */
export function CommandMenu({ open, onOpenChange, userId, session }: CommandMenuProps) {
    const tools = useMakeTools();
    const [stack, setStack] = useState<Frame[]>([{ page: null, query: "" }]);
    const [memory, setMemory] = useState<PaletteMemory>(() => readMemory(userId));
    const [seenSession, setSeenSession] = useState(session);
    if (seenSession !== session) {
        setSeenSession(session);
        setStack([{ page: null, query: "" }]);
        setMemory(readMemory(userId));
    }

    const frame = stack[stack.length - 1] as Frame;
    const depth = stack.length - 1;

    /**
     * Every prop below keeps its identity across renders that don't change it, so the memoised page
     * skips the re-render a navigation or `?sheets=` change causes here (the URL hooks in
     * `useMakeTools`) — the closed palette then does no work at all.
     */
    const ctx = useMemo<RunContext>(
        () => ({
            navigate: tools.navigate,
            push: (page) => setStack((s) => [...s, { page, query: "" }]),
            close: () => onOpenChange(false),
        }),
        [tools.navigate, onOpenChange],
    );
    const back = useCallback(() => {
        if (depth < 1) return false;
        setStack((s) => s.slice(0, -1));
        return true;
    }, [depth]);
    const crumbs = useMemo(
        () => [
            { id: "root", label: tools.t("title") },
            ...stack.slice(1).map((f, i) => ({ id: `${i}:${f.page?.id ?? ""}`, label: f.page?.title ?? "" })),
        ],
        [stack, tools],
    );
    const onCrumb = useCallback((index: number) => setStack((s) => s.slice(0, index + 1)), []);
    const onQuery = useCallback(
        (query: string) => setStack((s) => [...s.slice(0, -1), { ...(s[s.length - 1] as Frame), query }]),
        [],
    );
    const onRemember = useCallback(
        (id: string, thing: Command["remember"]) => setMemory(rememberRun(userId, id, thing)),
        [userId],
    );

    return (
        <PageView
            key={`${depth}:${frame.page?.id ?? "root"}`}
            open={open}
            onOpenChange={onOpenChange}
            tools={tools}
            page={frame.page}
            depth={depth}
            query={frame.query}
            crumbs={crumbs}
            onCrumb={onCrumb}
            onQuery={onQuery}
            onBack={back}
            memory={memory}
            onRemember={onRemember}
            ctx={ctx}
        />
    );
}

interface PageViewProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    tools: Tools;
    page: CommandPage | null;
    depth: number;
    query: string;
    crumbs: { id: string; label: string }[];
    onCrumb: (index: number) => void;
    onQuery: (query: string) => void;
    onBack: () => boolean;
    memory: PaletteMemory;
    onRemember: (commandId: string, thing: Command["remember"]) => void;
    ctx: RunContext;
}

/** The root's rows hook as a page object, so the root and entity pages render through one path. */
function useRootPage(tools: Tools, memory: PaletteMemory, boost: (id: string) => number): CommandPage {
    return useMemo(
        () => ({
            id: "root",
            title: tools.t("title"),
            ranked: true,
            // oxlint-disable-next-line react-hooks/rules-of-hooks -- invoked only as `page.useRows` during PageView render, never conditionally
            useRows: (q: string) => useRootRows(tools, q, memory, boost),
        }),
        [tools, memory, boost],
    );
}

/** One palette page. Keyed by the stack position, so its rows hook is always the same hook. */
const PageView = memo(function PageView({
    open,
    onOpenChange,
    tools,
    page,
    depth,
    query,
    crumbs,
    onCrumb,
    onQuery,
    onBack,
    memory,
    onRemember,
    ctx,
}: PageViewProps) {
    const { t } = tools;
    /** Boost frozen at mount: re-ranking while the operator runs commands would shuffle rows under the cursor. */
    const [boost] = useState(() => boostOf(memory));
    const rootPage = useRootPage(tools, memory, boost);
    const current = page ?? rootPage;
    const deferred = useDeferredValue(query);
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- PageView is keyed by page, so this is always the same hook
    const rows = current.useRows(deferred);
    const [busy, setBusy] = useState<string | null>(null);

    const commands = useMemo(() => {
        const list = current.ranked
            ? rows.commands
            : rank(rows.commands, deferred).map((r) => ({ ...r.item, marks: r.match.marks }));
        const seen = new Set<string>();
        return list.filter((c) => !seen.has(c.id) && Boolean(seen.add(c.id)));
    }, [current.ranked, rows.commands, deferred]);
    const byId = useMemo(() => new Map(commands.map((c) => [c.id, c])), [commands]);

    /** Row items apart from the pending counts, so a fetch starting or landing keeps every row's identity. */
    const itemsByGroup = useMemo(() => {
        const map = new Map<string, CommandPaletteItem[]>();
        for (const c of commands) {
            const list = map.get(c.group) ?? [];
            list.push({
                id: c.id,
                title: c.title,
                marks: c.marks,
                subtitle: c.subtitle,
                icon: c.icon,
                shortcut: c.shortcut,
                own: c.own,
                leadsToPage: c.page !== undefined,
                busy: busy === c.id,
            });
            map.set(c.group, list);
        }
        return map;
    }, [commands, busy]);

    const groups = useMemo<CommandPaletteGroup[]>(() => {
        return COMMAND_GROUPS.flatMap((group) => {
            const items = itemsByGroup.get(group) ?? [];
            const pending = rows.pending?.[group] ?? 0;
            if (items.length === 0 && pending === 0) return [];
            return [{ id: group, label: t(`groups.${group}`), items, pending: Math.max(0, pending - items.length) }];
        });
    }, [itemsByGroup, rows.pending, t]);

    async function run(item: CommandPaletteItem) {
        const command = byId.get(item.id);
        if (command === undefined || busy !== null) return;
        if (depth === 0) onRemember(baseId(command.id), command.remember);
        if (command.page !== undefined) {
            ctx.push(command.page());
            return;
        }
        if (command.perform === undefined) return;
        const result = command.perform(ctx);
        if (result instanceof Promise) {
            setBusy(command.id);
            const outcome = await result.catch(() => {
                tools.failed();
                return "stay" as const;
            });
            setBusy(null);
            if (outcome === "stay") return;
        }
        ctx.close();
    }

    const q = query.trim();
    return (
        <CommandPalette
            open={open}
            onOpenChange={onOpenChange}
            labels={{
                title: t("title"),
                trail: t("trail"),
                close: t("close"),
                results: (count) => t("results", { count }),
                loading: t("searching"),
            }}
            crumbs={crumbs}
            onCrumb={onCrumb}
            query={query}
            onQueryChange={onQuery}
            placeholder={page?.placeholder ?? t("placeholder")}
            groups={groups}
            empty={
                q.length > 0
                    ? {
                          title: t("empty.title", { query: q }),
                          description: t("empty.hint"),
                          art: <EmptyIllustration name="search" accent={false} className="mb-2 h-auto w-28" />,
                      }
                    : { title: t("empty.idle") }
            }
            error={rows.error ? { title: t("error"), retry: t("retry"), onRetry: () => rows.retry?.() } : null}
            footer={
                <>
                    <CommandPaletteHint keys={["↑", "↓"]} label={t("keys.move")} />
                    <CommandPaletteHint keys={["↵"]} label={t("keys.run")} />
                    {depth > 0 && <CommandPaletteHint keys={["⌫"]} label={t("keys.back")} />}
                    <CommandPaletteHint keys={["Esc"]} label={depth > 0 ? t("keys.back") : t("keys.close")} />
                </>
            }
            viewKey={`${depth}:${current.id}`}
            onRun={(item) => void run(item)}
            onBack={onBack}
        />
    );
});
