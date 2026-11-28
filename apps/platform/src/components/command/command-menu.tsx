"use client";

import { boostOf, createPaletteMemory } from "@calibra/shared/palette-memory";
import { useTranslations } from "next-intl";
import { createElement, useDeferredValue, useMemo, useState } from "react";

import type { ShopActionRequest } from "#/components/shop/ShopActionDialogs";
import {
    CommandPalette,
    type CommandPaletteGroup,
    CommandPaletteHint,
    type CommandPaletteItem,
} from "#/components/ui/command-palette";
import { useRouter } from "#/lib/i18n/navigation";
import { useModKeyLabel } from "#/lib/platform";
import { useTenants } from "#/lib/queries";

import { baseId, COMMAND_GROUPS, type CommandTools, type ConsoleMemory, type RememberedKind, rootCommands } from "./commands";

/** The console palette's per-device memory, under `calibra.platform.palette:<userId>`. */
const memoryStore = createPaletteMemory<RememberedKind>("calibra.platform.palette");

interface CommandMenuProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    userId: number | string;
    /** Bumped on every opening: the palette resets its query and re-reads its memory. */
    session: number;
    onAction: (request: ShopActionRequest) => void;
    onShortcuts: () => void;
}

/**
 * The console command palette (⌘K / Ctrl K, or `/` off a list screen) on the shared panel-kit shell:
 * quick navigation, live shop search and per-shop operator actions, fuzzy-ranked with recents and
 * frecency. Stays mounted (Base UI needs a closed root in place to animate the next open) and resets
 * whenever `session` changes.
 */
export function CommandMenu({ open, onOpenChange, userId, session, onAction, onShortcuts }: CommandMenuProps) {
    const t = useTranslations("Command");
    const tl = useTranslations("Lifecycle");
    const router = useRouter();
    const modKey = useModKeyLabel();

    const [query, setQuery] = useState("");
    const [memory, setMemory] = useState<ConsoleMemory>(() => memoryStore.read(userId));
    /** Boost frozen per opening: re-ranking while the operator runs commands would shuffle rows under the cursor. */
    const [boost, setBoost] = useState(() => boostOf(memory));
    const [seenSession, setSeenSession] = useState(session);
    if (seenSession !== session) {
        const fresh = memoryStore.read(userId);
        setSeenSession(session);
        setQuery("");
        setMemory(fresh);
        setBoost(() => boostOf(fresh));
    }

    const deferred = useDeferredValue(query);
    const q = deferred.trim();
    const shopsQuery = useTenants({ page: 1, q: q || undefined });
    const shops = useMemo(() => shopsQuery.data?.data ?? [], [shopsQuery.data]);

    const tools = useMemo<CommandTools>(
        () => ({
            labels: { command: (key) => t(key as never), lifecycle: (key) => tl(key as never) },
            navigate: (href) => router.push(href),
            requestAction: onAction,
            openShortcuts: onShortcuts,
        }),
        [t, tl, router, onAction, onShortcuts],
    );

    const commands = useMemo(
        () => rootCommands({ tools, query: deferred, shops, memory, boost }),
        [tools, deferred, shops, memory, boost],
    );
    const byId = useMemo(() => new Map(commands.map((c) => [c.id, c])), [commands]);

    const shopsPending = shopsQuery.isFetching && shops.length === 0;
    const groups = useMemo<CommandPaletteGroup[]>(
        () =>
            COMMAND_GROUPS.flatMap((group) => {
                const items: CommandPaletteItem[] = commands
                    .filter((c) => c.group === group)
                    .map((c) => ({
                        id: c.id,
                        title: c.title,
                        marks: c.marks,
                        subtitle: c.subtitle === undefined ? undefined : <span className="font-mono">{c.subtitle}</span>,
                        icon: c.icon === undefined ? undefined : createElement(c.icon),
                        own: c.own,
                    }));
                const pending = group === "shops" && shopsPending ? 3 : 0;
                if (items.length === 0 && pending === 0) return [];
                const label = group === "recent" ? t("groups.recent") : t(group);
                return [{ id: group, label, items, pending }];
            }),
        [commands, shopsPending, t],
    );

    function run(item: CommandPaletteItem) {
        const command = byId.get(item.id);
        if (command === undefined) return;
        setMemory(memoryStore.remember(userId, baseId(command.id), command.remember));
        onOpenChange(false);
        command.perform();
    }

    const typed = query.trim();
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
            crumbs={[{ id: "root", label: t("title") }]}
            onCrumb={() => undefined}
            query={query}
            onQueryChange={setQuery}
            placeholder={t("placeholder")}
            groups={groups}
            empty={
                typed.length > 0
                    ? { title: t("empty.title", { query: typed }), description: t("empty.hint") }
                    : { title: t("noResults") }
            }
            error={
                shopsQuery.isError && shops.length === 0
                    ? { title: t("error"), retry: t("retry"), onRetry: () => void shopsQuery.refetch() }
                    : null
            }
            footer={
                <>
                    <CommandPaletteHint keys={["↑", "↓"]} label={t("keys.move")} />
                    <CommandPaletteHint keys={["↵"]} label={t("keys.run")} />
                    <CommandPaletteHint keys={["Esc"]} label={t("keys.close")} />
                    <CommandPaletteHint keys={[modKey, "K"]} label={t("keys.toggle")} />
                </>
            }
            viewKey="root"
            onRun={run}
            onBack={() => false}
        />
    );
}
