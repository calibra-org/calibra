"use client";

// oxlint-disable jsx-a11y/prefer-tag-over-role -- an APG combobox: the search input drives a grouped `listbox` of
// composed `option`s through `aria-activedescendant`; no native element carries these semantics.
// oxlint-disable jsx-a11y/click-events-have-key-events -- options pick on click; every keyboard path runs through
// the combobox input's `pickerKeyAction` handler, per the active-descendant pattern.

import {
    LINK_GROUPS,
    LINK_VERSION,
    type LinkGroup,
    type LinkTarget,
    type LinkValue,
    looksLikeLink,
    flattenOptions,
    isInsecureHref,
    normalizeExternal,
    optionLink,
    parseLinkInput,
    type PasteState,
    type PickerOption,
    type PickerSection,
    pickerKeyAction,
    pickerSections,
} from "@raayti/links";
import { directionFor, isLocale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import {
    type KeyboardEvent,
    type MouseEvent,
    type ReactNode,
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from "react";

import { EmptyState } from "#/components/empty-state";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Kbd } from "#/components/ui/kbd";
import { Skeleton } from "#/components/ui/skeleton";
import { Spinner } from "#/components/ui/spinner";
import {
    ArrowStart,
    Check,
    ChevronEnd,
    ExternalLink,
    EyeOff,
    FolderTree,
    Globe,
    RefreshCw,
    Search,
    SearchX,
    TriangleAlert,
} from "#/icons";
import { lookupLinkPath, rememberTargets, useLinkRecents, useLinkSearch } from "#/lib/queries/links";
import { cn } from "#/lib/utils";

import { describeLink } from "./describe";
import { isCurrent, withHttps } from "./href";
import { PathPreview, TargetThumb } from "./link-chip";

/** The kind filters: every group but `external`, which is the "External link" mode instead. */
const FILTERS: ReadonlyArray<LinkGroup | "all"> = ["all", ...LINK_GROUPS.filter((group) => group !== "external")];

/** Skeleton rows while the first answer loads; the list keeps its fixed height either way. */
const SKELETON_ROWS = 7;

export interface LinkPickerPanelProps {
    /** The current link, marked in the list. */
    value: LinkValue | null;
    /** A target was chosen. `target` is `null` for an address the API knows nothing about. */
    onPick: (link: LinkValue, target: LinkTarget | null) => void;
    /** Escape, or the host's close request. */
    onClose: () => void;
    /**
     * When set, "External link" hands off to the host (the rich-text editor's address field, which
     * also takes `mailto:` / `tel:`) with whatever was typed, instead of the panel's own address form.
     */
    onExternal?: (initial: string) => void;
    /** Hosts that are this shop: their URLs, pasted, become shop links. */
    shopHosts?: readonly string[];
    /** Focus the search box on mount (the panel lazy-loads, so the host cannot do it). */
    autoFocus?: boolean;
    className?: string;
}

/** `<bdi>` for technical terms inside translated sentences (`https`, `URL`). */
function bdi(chunks: ReactNode) {
    return <bdi dir="ltr">{chunks}</bdi>;
}

/** The DOM id of an option, for `aria-activedescendant`. */
function optionDomId(base: string, option: PickerOption): string {
    return `${base}-${option.id.replace(/[^a-zA-Z0-9_-]/g, (char) => `_${char.charCodeAt(0)}`)}`;
}

/** The entity target an option carries, if any. */
function optionTarget(option: PickerOption): LinkTarget | null {
    switch (option.type) {
        case "target":
        case "parent":
        case "paste":
            return option.target;
        default:
            return null;
    }
}

/** The pasted-address lookup: shop slug paths ask the API which row they are. */
function usePaste(query: string, shopHosts: readonly string[] | undefined): PasteState | null {
    const locale = useLocale();
    const pasting = looksLikeLink(query);
    const parsed = useMemo(() => (pasting ? parseLinkInput(query, { shopHosts }) : null), [pasting, query, shopHosts]);
    const lookupPath = parsed?.type === "lookup" && parsed.link.kind === "path" ? parsed.link.href : null;
    const [answer, setAnswer] = useState<{ path: string; resolved: PasteState["resolved"] } | null>(null);

    useEffect(() => {
        if (lookupPath === null) return;
        const controller = new AbortController();
        const timer = setTimeout(() => {
            lookupLinkPath(locale, lookupPath, controller.signal).then(
                (resolved) => setAnswer({ path: lookupPath, resolved }),
                () => {
                    if (!controller.signal.aborted) setAnswer({ path: lookupPath, resolved: null });
                },
            );
        }, 200);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [locale, lookupPath]);

    const settled = lookupPath !== null && answer?.path === lookupPath;
    const resolved = settled ? answer.resolved : null;
    const pending = lookupPath !== null && !settled;
    return useMemo(() => (parsed ? { input: query, parsed, resolved, pending } : null), [parsed, query, resolved, pending]);
}

/**
 * The link picker's panel: one search box (a combobox driving a grouped listbox), kind filters,
 * recents and suggestions for an empty query, a category tree, paste detection, an external
 * address form, and keyboard operation through the shared model (`pickerKeyAction`). The list
 * order is the shared `pickerSections` model, so the admin lists exactly what the storefront
 * editor lists. Loaded lazily by its hosts; it renders the same fixed-height frame in every state
 * so typing, loading or an error never resizes the popover around it.
 */
export function LinkPickerPanel({
    value,
    onPick,
    onClose,
    onExternal,
    shopHosts,
    autoFocus = true,
    className,
}: LinkPickerPanelProps) {
    const t = useTranslations("LinkPicker");
    const locale = useLocale();
    const dir = isLocale(locale) ? directionFor(locale) : "ltr";
    const baseId = useId();
    const listboxId = `${baseId}-listbox`;
    const inputRef = useRef<HTMLInputElement>(null);

    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState(0);
    const [parent, setParent] = useState<number | null>(null);
    const [mode, setMode] = useState<"search" | "external">("search");
    const [externalDraft, setExternalDraft] = useState("");
    const [highlight, setHighlight] = useState<{ list: string; index: number }>({ list: "", index: -1 });

    const group = FILTERS[filter] ?? "all";
    const paste = usePaste(query, shopHosts);
    const search = useLinkSearch({ q: query, group, parent }, mode === "search" && paste === null);
    const { recents, add: addRecent } = useLinkRecents();

    const sections = useMemo(
        () => pickerSections({ query, group, data: search.data, recents, paste }),
        [query, group, search.data, recents, paste],
    );
    const options = useMemo(() => flattenOptions(sections), [sections]);
    const optionsKey = options.map((option) => option.id).join("|");
    const browsing = paste === null && search.data?.mode === "browse";
    const trail = useMemo(() => (browsing ? (search.data?.trail ?? []) : []), [browsing, search.data]);
    /** The highlight belongs to one list: a new list puts it back on its first option, so Enter picks what is on top. */
    const active = highlight.list === optionsKey ? highlight.index : options.length > 0 ? 0 : -1;
    const setActive = useCallback((index: number) => setHighlight({ list: optionsKey, index }), [optionsKey]);

    useEffect(() => {
        if (autoFocus) inputRef.current?.focus();
    }, [autoFocus]);

    const activeOption = active >= 0 ? options[active] : undefined;
    const activeId = activeOption ? optionDomId(baseId, activeOption) : undefined;

    useEffect(() => {
        if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
    }, [activeId]);

    const changeFilter = useCallback((next: number) => {
        setFilter(next);
        setParent(null);
    }, []);

    const goUp = useCallback(() => {
        const up = trail.at(-2);
        setParent(up && up.link.kind === "category" ? up.link.id : null);
    }, [trail]);

    const drill = useCallback((target: LinkTarget) => {
        if (target.link.kind !== "category") return;
        setQuery("");
        setParent(target.link.id);
    }, []);

    const openExternal = useCallback(
        (initial: string) => {
            if (onExternal) {
                onExternal(initial);
                return;
            }
            setExternalDraft(initial);
            setMode("external");
        },
        [onExternal],
    );

    const pick = useCallback(
        (option: PickerOption) => {
            if (option.type === "external") {
                openExternal(paste?.parsed.type === "link" && paste.parsed.external ? query.trim() : "");
                return;
            }
            if (option.type === "paste" && option.pending) return;
            const link = optionLink(option);
            if (!link) return;
            const target = optionTarget(option) ?? describeLink(link, t);
            if (target && option.type !== "search" && link.kind !== "url") {
                rememberTargets(locale, [target]);
                addRecent(target);
            }
            onPick(link, target);
        },
        [addRecent, locale, onPick, openExternal, paste, query, t],
    );

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        const action = pickerKeyAction(
            {
                key: event.key,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
                ctrlKey: event.ctrlKey,
                metaKey: event.metaKey,
                isComposing: event.nativeEvent.isComposing,
            },
            {
                count: options.length,
                active,
                filters: FILTERS.length,
                filter,
                dir,
                queryEmpty: query.trim() === "",
                activeHasChildren: activeOption?.type === "target" && activeOption.drill,
                canGoUp: browsing && parent !== null,
            },
        );
        if (action.type === "none") return;
        event.preventDefault();
        event.stopPropagation();
        switch (action.type) {
            case "move":
                setActive(action.active);
                break;
            case "pick": {
                const option = options[action.index];
                if (option) pick(option);
                break;
            }
            case "filter":
                changeFilter(action.filter);
                break;
            case "drill": {
                const option = options[action.index];
                if (option?.type === "target") drill(option.target);
                break;
            }
            case "up":
                goUp();
                break;
            case "close":
                onClose();
                break;
        }
    };

    if (mode === "external") {
        return (
            <ExternalForm
                initial={externalDraft}
                onBack={() => {
                    setMode("search");
                    requestAnimationFrame(() => inputRef.current?.focus());
                }}
                onApply={(href) => onPick({ v: LINK_VERSION, kind: "url", href }, null)}
                onClose={onClose}
                className={className}
            />
        );
    }

    const firstLoad = search.data === null && paste === null;
    const loading = firstLoad && (search.status === "loading" || search.status === "idle");
    const failed = search.status === "error" && paste === null;

    return (
        <div className={cn("flex w-full flex-col", className)} dir={dir}>
            <div className="flex flex-col gap-2 border-border border-b p-2">
                <div className="relative">
                    <Search
                        className="-translate-y-1/2 pointer-events-none absolute start-2.5 top-1/2 size-4 text-muted-foreground"
                        aria-hidden="true"
                    />
                    <Input
                        ref={inputRef}
                        role="combobox"
                        aria-expanded="true"
                        aria-controls={listboxId}
                        aria-activedescendant={activeId}
                        aria-autocomplete="list"
                        aria-label={t("searchLabel")}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={t("searchPlaceholder")}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={onKeyDown}
                        className="ps-8"
                    />
                </div>
                <div role="toolbar" aria-label={t("filtersLabel")} className="-mx-0.5 flex gap-1 overflow-x-auto px-0.5 pb-0.5">
                    {FILTERS.map((entry, index) => (
                        <button
                            key={entry}
                            type="button"
                            tabIndex={-1}
                            aria-pressed={index === filter}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => {
                                changeFilter(index);
                                inputRef.current?.focus();
                            }}
                            className={cn(
                                "h-6 shrink-0 rounded-full border px-2.5 text-xs transition-colors",
                                index === filter
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border-strong bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                            )}
                        >
                            {t(`filters.${entry}`)}
                        </button>
                    ))}
                </div>
            </div>

            <div className="flex h-80 min-h-0 flex-col">
                {browsing ? <TreeTrail trail={trail} onUp={goUp} onJump={setParent} /> : null}
                {failed && search.data !== null ? (
                    <div
                        role="alert"
                        className="flex shrink-0 items-center gap-2 border-border border-b bg-danger-subtle px-3 py-1.5 text-danger text-xs"
                    >
                        <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className="flex-1">{t("error.title")}</span>
                        <Button type="button" variant="link" size="xs" tone="danger" onClick={search.retry}>
                            {t("error.retry")}
                        </Button>
                    </div>
                ) : null}
                <div
                    id={listboxId}
                    role="listbox"
                    aria-label={t("listLabel")}
                    aria-busy={search.status === "loading" || undefined}
                    className={cn(
                        "min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 transition-opacity",
                        search.stale && paste === null && "opacity-60",
                    )}
                >
                    {loading ? <SkeletonRows /> : null}
                    {failed && search.data === null ? <ErrorState onRetry={search.retry} /> : null}
                    {!loading && !failed && options.length === 0 ? <PickerEmpty query={query} browsing={browsing} /> : null}
                    {sections.map((section) => (
                        <OptionGroup
                            key={section.kind}
                            baseId={baseId}
                            section={section}
                            options={options}
                            active={active}
                            value={value}
                            onHover={setActive}
                            onPick={pick}
                            onDrill={drill}
                        />
                    ))}
                </div>
            </div>

            <p className="hidden items-center gap-3 border-border border-t px-3 py-1.5 text-[0.6875rem] text-muted-foreground pointer-fine:flex">
                <KeyHint keys="Up+Down" label={t("hint.move")} />
                <KeyHint keys="↵" label={t("hint.pick")} />
                <KeyHint keys="Tab" label={t("hint.filter")} />
                <KeyHint keys="Esc" label={t("hint.close")} />
            </p>
            <span className="sr-only" aria-live="polite">
                {search.status === "ready" || paste !== null ? t("results", { count: options.length }) : ""}
            </span>
        </div>
    );
}

function KeyHint({ keys, label }: { keys: string; label: string }) {
    return (
        <span className="flex items-center gap-1.5">
            <Kbd keys={keys} size="sm" />
            {label}
        </span>
    );
}

function SkeletonRows() {
    return (
        <div aria-hidden="true">
            {Array.from({ length: SKELETON_ROWS }, (_, index) => (
                <div key={index} className="flex h-11 items-center gap-2.5 px-2">
                    <Skeleton className="size-8 rounded-md" />
                    <span className="flex flex-1 flex-col gap-1.5">
                        <Skeleton className="h-3 w-2/5" />
                        <Skeleton className="h-2.5 w-1/4" />
                    </span>
                </div>
            ))}
        </div>
    );
}

function PickerEmpty({ query, browsing }: { query: string; browsing: boolean }) {
    const t = useTranslations("LinkPicker");
    let message = t("empty.suggest");
    if (browsing) message = t("empty.tree");
    else if (query.trim()) message = t("empty.search", { query: query.trim() });
    return (
        <EmptyState
            size="inline"
            intent={query.trim() ? "no-results" : "first-use"}
            icon={SearchX}
            description={message}
            className="h-full"
        />
    );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations("LinkPicker");
    return (
        <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm">
            <TriangleAlert className="size-5 text-danger" aria-hidden="true" />
            <p className="text-muted-foreground">{t("error.title")}</p>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                <RefreshCw aria-hidden="true" />
                {t("error.retry")}
            </Button>
        </div>
    );
}

interface TreeTrailProps {
    trail: readonly LinkTarget[];
    onUp: () => void;
    onJump: (parent: number | null) => void;
}

/** Breadcrumb over the category tree: a back control, then "All categories" › … › the current one. */
function TreeTrail({ trail, onUp, onJump }: TreeTrailProps) {
    const t = useTranslations("LinkPicker");
    const keepFocus = (event: MouseEvent) => event.preventDefault();
    return (
        <nav aria-label={t("breadcrumb")} className="flex h-9 shrink-0 items-center gap-1 border-border border-b px-1.5 text-xs">
            <IconButton
                type="button"
                variant="ghost"
                size="xs"
                tabIndex={-1}
                aria-label={t("back")}
                // oxlint-disable-next-line raayti/disabled-says-why -- already at the top of the tree
                disabled={trail.length === 0}
                onMouseDown={keepFocus}
                onClick={onUp}
            >
                <ArrowStart aria-hidden="true" />
            </IconButton>
            <ol className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
                <li className="shrink-0">
                    <button
                        type="button"
                        tabIndex={-1}
                        onMouseDown={keepFocus}
                        onClick={() => onJump(null)}
                        className="rounded px-1 text-muted-foreground hover:text-foreground"
                    >
                        {t("allCategories")}
                    </button>
                </li>
                {trail.map((crumb, index) => {
                    const last = index === trail.length - 1;
                    return (
                        <li key={crumb.key} className="flex min-w-0 items-center gap-1">
                            <ChevronEnd className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                            {last ? (
                                <span aria-current="location" className="truncate font-medium">
                                    {crumb.label}
                                </span>
                            ) : (
                                <button
                                    type="button"
                                    tabIndex={-1}
                                    onMouseDown={keepFocus}
                                    onClick={() => onJump(crumb.link.kind === "category" ? crumb.link.id : null)}
                                    className="truncate rounded px-1 text-muted-foreground hover:text-foreground"
                                >
                                    {crumb.label}
                                </button>
                            )}
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}

interface OptionGroupProps {
    baseId: string;
    section: PickerSection;
    options: readonly PickerOption[];
    active: number;
    value: LinkValue | null;
    onHover: (index: number) => void;
    onPick: (option: PickerOption) => void;
    onDrill: (target: LinkTarget) => void;
}

/** One labelled group of the listbox (a kind, the recents, the tree, the actions). */
function OptionGroup({ baseId, section, options, active, value, onHover, onPick, onDrill }: OptionGroupProps) {
    const t = useTranslations("LinkPicker");
    const headingId = `${baseId}-group-${section.kind}`;
    return (
        <div role="group" aria-labelledby={headingId} className="pb-1">
            <div id={headingId} role="presentation" className="px-2 pt-2 pb-1 font-medium text-[0.6875rem] text-muted-foreground">
                {t(`sections.${section.kind}`)}
            </div>
            {section.options.map((option) => {
                const index = options.indexOf(option);
                return (
                    <OptionRow
                        key={option.id}
                        id={optionDomId(baseId, option)}
                        option={option}
                        active={index === active}
                        current={isCurrent(value, optionLink(option))}
                        onHover={() => onHover(index)}
                        onPick={() => onPick(option)}
                        onDrill={onDrill}
                    />
                );
            })}
        </div>
    );
}

interface OptionRowProps {
    id: string;
    option: PickerOption;
    active: boolean;
    current: boolean;
    onHover: () => void;
    onPick: () => void;
    onDrill: (target: LinkTarget) => void;
}

/** One option. Rows are a fixed 44px so swapping results never shifts the list. */
function OptionRow({ id, option, active, current, onHover, onPick, onDrill }: OptionRowProps) {
    const t = useTranslations("LinkPicker");
    const drillTarget = option.type === "target" && option.drill ? option.target : null;
    return (
        <div
            id={id}
            role="option"
            tabIndex={-1}
            aria-selected={active}
            aria-current={current || undefined}
            onMouseMove={active ? undefined : onHover}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onPick}
            className={cn(
                "flex h-11 cursor-pointer items-center gap-2.5 rounded-md px-2",
                active && "bg-accent text-accent-foreground",
            )}
        >
            <OptionBody option={option} />
            {current ? <Check className="size-4 shrink-0 text-selected-foreground" aria-label={t("selected")} /> : null}
            {drillTarget ? (
                <IconButton
                    type="button"
                    variant="ghost"
                    size="xs"
                    tabIndex={-1}
                    tooltip={false}
                    aria-label={t("drill", { name: drillTarget.label })}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                        event.stopPropagation();
                        onDrill(drillTarget);
                    }}
                >
                    <ChevronEnd aria-hidden="true" />
                </IconButton>
            ) : null}
        </div>
    );
}

/** Two lines of text beside a thumb; the second may be a path, a note or a warning. */
function TwoLines({ primary, secondary }: { primary: ReactNode; secondary?: ReactNode }) {
    return (
        <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm">{primary}</span>
            {secondary ? <span className="min-w-0 truncate text-muted-foreground text-xs">{secondary}</span> : null}
        </span>
    );
}

function ActionThumb({ children }: { children: ReactNode }) {
    return (
        <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border border-dashed text-muted-foreground"
        >
            {children}
        </span>
    );
}

function OptionBody({ option }: { option: PickerOption }) {
    const t = useTranslations("LinkPicker");
    switch (option.type) {
        case "target": {
            const { target } = option;
            return (
                <>
                    <TargetThumb kind={target.kind} thumbnail={target.thumbnail} />
                    <TwoLines
                        primary={<span title={target.label}>{target.label}</span>}
                        secondary={
                            target.published ? (
                                (target.secondary ?? <PathPreview path={target.path} />)
                            ) : (
                                <span className="flex items-center gap-1">
                                    <EyeOff className="size-3 shrink-0" aria-hidden="true" />
                                    {t("hidden")}
                                </span>
                            )
                        }
                    />
                </>
            );
        }
        case "parent":
            return (
                <>
                    <ActionThumb>
                        <FolderTree className="size-4" />
                    </ActionThumb>
                    <TwoLines
                        primary={t("parentOption", { name: option.target.label })}
                        secondary={<PathPreview path={option.target.path} />}
                    />
                </>
            );
        case "paste": {
            if (option.pending) {
                return (
                    <>
                        <ActionThumb>
                            <Spinner size="sm" />
                        </ActionThumb>
                        <TwoLines
                            primary={t("paste.lookup")}
                            secondary={<PathPreview path={"href" in option.link ? option.link.href : null} />}
                        />
                    </>
                );
            }
            if (option.target) {
                return (
                    <>
                        <TargetThumb kind={option.target.kind} thumbnail={option.target.thumbnail} />
                        <TwoLines primary={option.target.label} secondary={<PathPreview path={option.target.path} />} />
                    </>
                );
            }
            const href = "href" in option.link ? option.link.href : null;
            return (
                <>
                    <ActionThumb>
                        {option.external ? <Globe className="size-4" /> : <ExternalLink className="size-4" />}
                    </ActionThumb>
                    <TwoLines
                        primary={option.external ? t("paste.external") : t("paste.shopLink")}
                        secondary={
                            option.insecure ? (
                                <span className="flex items-center gap-1 text-warning">
                                    <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
                                    {t.rich("paste.insecure", { bdi })}
                                </span>
                            ) : (
                                <PathPreview path={href} />
                            )
                        }
                    />
                </>
            );
        }
        case "search":
            return (
                <>
                    <ActionThumb>
                        <Search className="size-4" />
                    </ActionThumb>
                    <TwoLines primary={t("searchShop", { query: option.query })} />
                </>
            );
        case "external":
            return (
                <>
                    <ActionThumb>
                        <Globe className="size-4" />
                    </ActionThumb>
                    <TwoLines primary={t("externalOption")} />
                </>
            );
    }
}

interface ExternalFormProps {
    initial: string;
    onBack: () => void;
    onApply: (href: string) => void;
    onClose: () => void;
    className?: string;
}

/** "Link to another website": one address field, validated with the shared `normalizeExternal`. */
function ExternalForm({ initial, onBack, onApply, onClose, className }: ExternalFormProps) {
    const t = useTranslations("LinkPicker.external");
    const tRoot = useTranslations("LinkPicker");
    const locale = useLocale();
    const inputId = useId();
    const messageId = useId();
    const [draft, setDraft] = useState(initial);
    const [invalid, setInvalid] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const href = normalizeExternal(withHttps(draft));
    const insecure = href !== null && isInsecureHref(href);

    useEffect(() => {
        inputRef.current?.focus();
    }, []);

    const apply = () => {
        if (href === null) {
            setInvalid(true);
            return;
        }
        onApply(href);
    };

    return (
        <div className={cn("flex w-full flex-col", className)} dir={isLocale(locale) ? directionFor(locale) : "ltr"}>
            <div className="flex items-center gap-1 border-border border-b p-2">
                <IconButton type="button" variant="ghost" size="xs" aria-label={t("back")} onClick={onBack}>
                    <ArrowStart aria-hidden="true" />
                </IconButton>
                <span className="font-medium text-sm">{t("title")}</span>
            </div>
            <div className="flex h-80 flex-col gap-2 p-3">
                <label htmlFor={inputId} className="font-medium text-xs">
                    {t("label")}
                </label>
                <Input
                    ref={inputRef}
                    id={inputId}
                    dir="ltr"
                    inputMode="url"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="https://"
                    value={draft}
                    aria-invalid={invalid || undefined}
                    aria-describedby={invalid || insecure ? messageId : undefined}
                    onChange={(event) => {
                        setDraft(event.target.value);
                        setInvalid(false);
                    }}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") {
                            event.preventDefault();
                            apply();
                        } else if (event.key === "Escape") {
                            event.preventDefault();
                            onClose();
                        }
                    }}
                />
                {invalid ? (
                    <p id={messageId} role="alert" className="text-danger text-xs">
                        {t.rich("invalid", { bdi })}
                    </p>
                ) : null}
                {!invalid && insecure ? (
                    <p id={messageId} className="flex items-start gap-1 text-warning text-xs">
                        <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                        <span>{tRoot.rich("paste.insecure", { bdi })}</span>
                    </p>
                ) : null}
                <div className="mt-auto flex justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={onBack}>
                        {t("back")}
                    </Button>
                    <Button variant="primary" type="button" size="sm" onClick={apply}>
                        {t("apply")}
                    </Button>
                </div>
            </div>
        </div>
    );
}

export default LinkPickerPanel;
