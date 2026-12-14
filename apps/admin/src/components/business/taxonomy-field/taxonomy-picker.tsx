"use client";

import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import {
    type ClipboardEvent,
    type ComponentProps,
    type KeyboardEvent,
    type ReactElement,
    useMemo,
    useRef,
    useState,
} from "react";

import { Kbd } from "#/components/ui/kbd";
import {
    MENU_ITEM_CLASS,
    MENU_ITEM_SELECTED_CLASS,
    MENU_MOTION_CLASS,
    MenuCheckbox,
    MenuItemCheck,
} from "#/components/ui/menu-item";
import { ScrollArea } from "#/components/ui/scroll-area";
import { Skeleton } from "#/components/ui/skeleton";
import { Spinner } from "#/components/ui/spinner";
import { Plus, Search } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import {
    buildTaxonomyIndex,
    canCreate,
    PATH_SEPARATOR,
    pickerRows,
    splitTokens,
    TOKEN_SEPARATORS,
    type TaxonomyId,
    type TaxonomyNode,
    type TaxonomyRow,
} from "./taxonomy-model";
import type { TaxonomySource } from "./taxonomy-sources";

/** The most rows a popup renders; a longer list narrows by search. */
const ROW_LIMIT = 200;

type PickerItem =
    | { key: string; type: "node"; row: TaxonomyRow }
    | { key: "null"; type: "null"; label: string }
    | { key: "create"; type: "create"; name: string };

const nodeKey = (id: TaxonomyId) => `n:${String(id)}`;
const sameItem = (a: PickerItem, b: PickerItem) => a.key === b.key;
const itemLabel = (item: PickerItem) =>
    item.type === "node" ? item.row.node.name : item.type === "null" ? item.label : item.name;

export interface TaxonomyPickerProps {
    source: TaxonomySource;
    /** Terms created in this session that the source has not refetched yet. */
    extraNodes?: readonly TaxonomyNode[];
    /** `multiple`: a checkbox per row, the popup stays open. `single`: an end check, picking closes. */
    mode: "multiple" | "single";
    selected: readonly TaxonomyId[];
    /** Multiple: add or remove one term. */
    onToggle?: (id: TaxonomyId) => void;
    /** Single: the picked term, or `null` for the {@link nullOption} row. */
    onPick?: (id: TaxonomyId | null) => void;
    /** Single: a first row that clears the value («همهٔ دسته‌ها», «بدون والد»). */
    nullOption?: string;
    /** Terms the picker never offers (a category and its subtree in its own parent picker). */
    excludeIds?: ReadonlySet<TaxonomyId>;
    /** Offer «ساخت «…»» for a name no term has. */
    onCreate?: (name: string) => Promise<void>;
    /** Tags: Enter, a comma or a pasted list adds every name (existing or new) at once. */
    onTokens?: (names: string[]) => Promise<void>;
    /** Overrides the kind's search placeholder. */
    searchPlaceholder?: string;
    disabled?: boolean;
    /** The trigger; receives Base UI's trigger props (spread them on a button). */
    renderTrigger: (props: ComponentProps<"button">) => ReactElement;
}

/**
 * The taxonomy popup: a Persian-aware search over the shop's terms that browses categories as an
 * indented tree, brands and tags by usage, and searches all of them through their parents. Base UI
 * Combobox (one tab stop, `aria-activedescendant`, ↑ / ↓ / Enter / Escape, first row highlighted);
 * many choices get a start checkbox, one choice an end check (design-system §6.10). It owns only the
 * search text; the selection belongs to the host ({@link TaxonomyField}, `CategoryFilter`, the
 * category parent picker).
 */
export function TaxonomyPicker({
    source,
    extraNodes,
    mode,
    selected,
    onToggle,
    onPick,
    nullOption,
    excludeIds,
    onCreate,
    onTokens,
    searchPlaceholder,
    disabled = false,
    renderTrigger,
}: TaxonomyPickerProps) {
    const t = useTranslations("TaxonomyField");
    const locale = useLocale() as Locale;
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [busy, setBusy] = useState(false);
    const highlighted = useRef<PickerItem | undefined>(undefined);
    const inputRef = useRef<HTMLInputElement>(null);
    const multi = mode === "multiple";
    const freeEntry = onTokens !== undefined;

    const index = useMemo(() => buildTaxonomyIndex([...source.nodes, ...(extraNodes ?? [])]), [source.nodes, extraNodes]);
    const items = useMemo<PickerItem[]>(() => {
        const rows = pickerRows(index, query, excludeIds).slice(0, ROW_LIMIT);
        const nodes: PickerItem[] = rows.map((row) => ({ key: nodeKey(row.node.id), type: "node", row }));
        const name = query.replace(/\s+/g, " ").trim();
        const create: PickerItem[] =
            (onCreate !== undefined || freeEntry) && !source.isPending && canCreate(index, name)
                ? [{ key: "create", type: "create", name }]
                : [];
        const none: PickerItem[] =
            nullOption !== undefined && name === "" ? [{ key: "null", type: "null", label: nullOption }] : [];
        /** Tags are free-form, so «ساخت» leads (Enter creates what was typed); elsewhere an existing term does. */
        return freeEntry ? [...none, ...create, ...nodes] : [...none, ...nodes, ...create];
    }, [index, query, excludeIds, onCreate, freeEntry, source.isPending, nullOption]);

    const selectedItems = useMemo<PickerItem[]>(() => {
        const out: PickerItem[] = selected.map((id) => {
            const node = index.byId.get(id) ?? { id, name: String(id) };
            return { key: nodeKey(id), type: "node", row: { node, depth: 0, ancestors: [], hit: false } };
        });
        if (!multi && out.length === 0 && nullOption !== undefined) out.push({ key: "null", type: "null", label: nullOption });
        return out;
    }, [selected, index, multi, nullOption]);

    const run = async (task: () => Promise<void>) => {
        setBusy(true);
        try {
            await task();
        } finally {
            setBusy(false);
        }
    };

    const commitText = (text: string) => {
        const names = splitTokens(text);
        if (names.length === 0 || onTokens === undefined) return;
        setQuery("");
        void run(() => onTokens(names));
    };

    const choose = (item: PickerItem) => {
        if (item.type === "create") {
            setQuery("");
            if (freeEntry) commitText(item.name);
            else if (onCreate !== undefined) void run(() => onCreate(item.name));
            if (!multi) setOpen(false);
            return;
        }
        if (multi) {
            if (item.type === "node") onToggle?.(item.row.node.id);
            setQuery("");
            return;
        }
        onPick?.(item.type === "node" ? item.row.node.id : null);
        setOpen(false);
    };

    const onValueChange = (next: PickerItem[] | PickerItem | null) => {
        if (multi) {
            const list = Array.isArray(next) ? next : [];
            const added = list.find((item) => !selectedItems.some((current) => sameItem(current, item)));
            const removed = selectedItems.find((current) => !list.some((item) => sameItem(current, item)));
            const changed = added ?? removed;
            if (changed !== undefined) choose(changed);
            return;
        }
        const item = Array.isArray(next) ? next[0] : next;
        if (item !== null && item !== undefined) choose(item);
        else setOpen(false);
    };

    const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (!freeEntry || event.nativeEvent.isComposing) return;
        const separator = event.key === "," || event.key === "،" || event.key === "؛" || event.key === ";";
        const enterWithoutRow = event.key === "Enter" && highlighted.current === undefined;
        if ((separator || enterWithoutRow) && query.trim() !== "") {
            event.preventDefault();
            event.stopPropagation();
            commitText(query);
        }
    };

    const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
        if (!freeEntry) return;
        const text = event.clipboardData.getData("text");
        if (!TOKEN_SEPARATORS.test(text)) return;
        event.preventDefault();
        commitText(`${query}${text}`);
    };

    const loading = source.isPending && source.nodes.length === 0;
    const emptyText = source.nodes.length === 0 && query.trim() === "" ? t(`noTerms.${source.kind}`) : t("noResults");

    return (
        <BaseCombobox.Root<PickerItem, boolean>
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (!next) setQuery("");
            }}
            multiple={multi}
            items={items}
            filteredItems={items}
            filter={null}
            value={(multi ? selectedItems : (selectedItems[0] ?? null)) as never}
            onValueChange={(next) => onValueChange(next as PickerItem[] | PickerItem | null)}
            isItemEqualToValue={sameItem}
            itemToStringLabel={itemLabel}
            inputValue={query}
            onInputValueChange={(next, details) => {
                if (details.reason === "input-change" || details.reason === "input-clear") setQuery(next);
            }}
            onItemHighlighted={(item) => {
                highlighted.current = item;
            }}
            autoHighlight
            disabled={disabled}
        >
            <BaseCombobox.Trigger render={renderTrigger} />
            <BaseCombobox.Portal>
                <BaseCombobox.Positioner
                    sideOffset={4}
                    align="start"
                    side="bottom"
                    collisionPadding={16}
                    className="z-(--z-popover)"
                >
                    <BaseCombobox.Popup
                        data-slot="taxonomy-picker"
                        initialFocus={inputRef}
                        className={cn(
                            "flex w-[min(22rem,calc(100vw-2rem))] min-w-(--anchor-width) flex-col overflow-hidden",
                            "rounded-lg border border-border bg-popover text-popover-foreground shadow-popover outline-none",
                            MENU_MOTION_CLASS,
                        )}
                    >
                        <div className="flex items-center gap-2 border-border border-b px-3 py-2">
                            <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <BaseCombobox.Input
                                placeholder={searchPlaceholder ?? t(`search.${source.kind}`)}
                                className="h-7 min-w-0 flex-1 border-0 bg-transparent text-ui outline-none placeholder:text-muted-foreground"
                                onKeyDown={onInputKeyDown}
                                onPaste={onPaste}
                                ref={inputRef}
                            />
                            <span className="grid size-3.5 shrink-0 place-items-center" aria-hidden="true">
                                {busy || source.isPending ? <Spinner size="sm" className="text-muted-foreground" /> : null}
                            </span>
                        </div>
                        <ScrollArea className="h-[min(18rem,50vh)]">
                            <BaseCombobox.List className="flex flex-col gap-px p-1">
                                {loading ? (
                                    <LoadingRows />
                                ) : items.length === 0 ? (
                                    <BaseCombobox.Empty className="px-3 py-6 text-center text-meta text-muted-foreground">
                                        {emptyText}
                                    </BaseCombobox.Empty>
                                ) : (
                                    items.map((item, position) => (
                                        <PickerOption
                                            key={item.key}
                                            item={item}
                                            index={position}
                                            multi={multi}
                                            selected={
                                                item.type === "null"
                                                    ? selected.length === 0
                                                    : item.type === "node" && selected.includes(item.row.node.id)
                                            }
                                            createLabel={item.type === "create" ? t("create", { name: item.name }) : ""}
                                            usage={
                                                item.type === "node" && (item.row.node.count ?? 0) > 0
                                                    ? formatNumber(item.row.node.count ?? 0, locale)
                                                    : null
                                            }
                                            usageTitle={
                                                item.type === "node"
                                                    ? t(usageKey(source.kind), { count: item.row.node.count ?? 0 })
                                                    : ""
                                            }
                                        />
                                    ))
                                )}
                            </BaseCombobox.List>
                        </ScrollArea>
                        {freeEntry ? (
                            <div className="flex items-center gap-3 border-border border-t px-3 py-1.5 text-faint text-micro">
                                <span className="flex items-center gap-1.5">
                                    <Kbd keys="Enter" size="sm" />
                                    {t("keys.add")}
                                </span>
                                <span className="flex items-center gap-1.5">
                                    <Kbd keys="," size="sm" />
                                    {t("keys.separate")}
                                </span>
                            </div>
                        ) : null}
                    </BaseCombobox.Popup>
                </BaseCombobox.Positioner>
            </BaseCombobox.Portal>
        </BaseCombobox.Root>
    );
}

function LoadingRows() {
    return (
        <div aria-hidden="true" className="flex flex-col gap-1 p-1">
            {[72, 56, 64, 48, 60].map((width) => (
                <div key={width} className="flex h-8 items-center gap-2 px-2">
                    <Skeleton className="size-4 rounded-sm" />
                    <Skeleton className="h-3 rounded-sm" style={{ width: `${width}%` }} />
                </div>
            ))}
        </div>
    );
}

interface PickerOptionProps {
    item: PickerItem;
    index: number;
    multi: boolean;
    selected: boolean;
    createLabel: string;
    usage: string | null;
    usageTitle: string;
}

/** One row: the start checkbox (many) or end check (one), the logo, the name with its path, the usage. */
function PickerOption({ item, index, multi, selected, createLabel, usage, usageTitle }: PickerOptionProps) {
    if (item.type === "create") {
        return (
            <BaseCombobox.Item value={item} index={index} className={cn(MENU_ITEM_CLASS, "h-auto min-h-8 py-1.5 text-link")}>
                <Plus className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{createLabel}</span>
            </BaseCombobox.Item>
        );
    }
    if (item.type === "null") {
        return (
            <BaseCombobox.Item
                value={item}
                index={index}
                className={cn(MENU_ITEM_CLASS, "h-auto min-h-8 py-1.5", selected && MENU_ITEM_SELECTED_CLASS)}
            >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <MenuItemCheck selected={selected} />
            </BaseCombobox.Item>
        );
    }
    const { node, depth, ancestors, hit } = item.row;
    return (
        <BaseCombobox.Item
            value={item}
            index={index}
            className={cn(MENU_ITEM_CLASS, "h-auto min-h-8 py-1.5", selected && MENU_ITEM_SELECTED_CLASS)}
            style={depth > 0 ? { paddingInlineStart: `${0.5 + depth * 1}rem` } : undefined}
        >
            {multi ? <MenuCheckbox checked={selected} /> : null}
            {node.imageUrl ? (
                // oxlint-disable-next-line nextjs/no-img-element -- a media thumbnail from the shop's own storage, 16px
                <img src={node.imageUrl} alt="" loading="lazy" className="size-5 shrink-0 rounded-sm bg-card object-contain" />
            ) : null}
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{node.name}</span>
                {hit && ancestors.length > 0 ? (
                    <span className="truncate font-normal text-faint text-micro">{ancestors.join(PATH_SEPARATOR)}</span>
                ) : null}
            </span>
            {usage !== null ? (
                <span title={usageTitle} className="shrink-0 font-normal text-faint text-micro tabular-nums">
                    {usage}
                </span>
            ) : null}
            {multi ? null : <MenuItemCheck selected={selected} />}
        </BaseCombobox.Item>
    );
}

/** The usage line counts products, or posts for the blog's taxonomies. */
function usageKey(kind: TaxonomySource["kind"]): "usage" | "postUsage" {
    return kind === "post_category" || kind === "post_tag" ? "postUsage" : "usage";
}
