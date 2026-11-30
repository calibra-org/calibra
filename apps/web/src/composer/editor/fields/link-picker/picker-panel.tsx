"use client";
// oxlint-disable jsx-a11y/prefer-tag-over-role -- the APG combobox pattern: a `listbox` of rich rows (thumbnail, name, path) grouped by kind and driven by `aria-activedescendant`; native `select` / `datalist` cannot render or group them

import {
    flattenOptions,
    isInsecureHref,
    LINK_GROUPS,
    type LinkGroup,
    type LinkTarget,
    type LinkValue,
    linkKey,
    looksLikeLink,
    normalizeExternal,
    optionLink,
    parseLinkInput,
    type PasteState,
    type ResolvedLinkPath,
    pickerKeyAction,
    type PickerOption,
    pickerSections,
} from "@calibra/links";
import { directionFor, type Locale } from "@calibra/shared/i18n";
import {
    AlertTriangle,
    ArrowLeft,
    Check,
    ChevronRight,
    CornerDownLeft,
    ExternalLink,
    Globe,
    Search,
    SearchX,
    X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";

import { useEditorStore } from "../../state/context";
import { Button, chipClasses, cn, FOCUS_RING, fieldClasses, ScrollArea, Skeleton, Spinner } from "../../ui";

import { describeLink, KindIcon, readablePath } from "./describe";
import { lookupPath, rememberTargets, useLinkSearch, useRecents } from "./use-link-data";

/**
 * The link picker's body (lazy-loaded the first time a link field opens). One search box searches
 * everything; kind filter chips narrow it; an empty box shows recents and suggestions, and the
 * Categories filter (or a category's chevron) browses the tree; a pasted shop URL is matched to
 * its target and another site's address becomes an external link (https checked). The list model
 * and the keyboard model are `@calibra/links`'s (`pickerSections`, `pickerKeyAction`), shared with
 * the admin's picker. Focus stays in the search box; the highlighted option is announced through
 * `aria-activedescendant`.
 */

/** Filters shown as chips (external links have their own action instead). */
const FILTERS: (LinkGroup | "all")[] = ["all", ...LINK_GROUPS.filter((group) => group !== "external")];

export interface LinkPickerPanelProps {
    value: LinkValue | null;
    /** Picks a link (`target` describes it for the chip and the recents). */
    onPick: (link: LinkValue, target: LinkTarget | null) => void;
    onClose: () => void;
    /** Phones: the panel fills the sheet instead of a fixed-height popover list. */
    fill?: boolean;
}

export default function LinkPickerPanel({ value, onPick, onClose, fill = false }: LinkPickerPanelProps) {
    const t = useTranslations("composer.links");
    const locale = useLocale();
    const dir = directionFor(locale as Locale);
    const store = useEditorStore();
    const listId = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);

    const [query, setQuery] = useState("");
    const [group, setGroup] = useState<LinkGroup | "all">("all");
    const [parent, setParent] = useState<number | null>(null);
    const [external, setExternal] = useState<string | null>(null);
    const [highlight, setHighlight] = useState<{ list: string; index: number }>({ list: "", index: 0 });
    const [lookup, setLookup] = useState<{ input: string; resolved: ResolvedLinkPath | null } | null>(null);
    const { recents, add } = useRecents();

    const pasting = looksLikeLink(query);
    const browsing = query.trim() === "" ? parent : null;
    const { state, retry } = useLinkSearch({ q: pasting ? "" : query, group, parent: browsing }, external === null && !pasting);

    /** A pasted address, parsed in the browser; only a slug path needs the API (`lookup`). */
    const parsed = useMemo(
        () => (pasting ? parseLinkInput(query, { shopHosts: [window.location.host] }) : null),
        [pasting, query],
    );
    const lookupHref = parsed?.type === "lookup" && parsed.link.kind === "path" ? parsed.link.href : null;
    useEffect(() => {
        if (!lookupHref) return;
        let live = true;
        const timer = setTimeout(async () => {
            const resolved = await lookupPath(store.api, lookupHref);
            if (live) setLookup({ input: lookupHref, resolved });
        }, 220);
        return () => {
            live = false;
            clearTimeout(timer);
        };
    }, [lookupHref, store]);
    const paste: PasteState | null = useMemo(() => {
        if (!parsed) return null;
        const done = lookupHref !== null && lookup?.input === lookupHref;
        return { input: query, parsed, resolved: done ? lookup.resolved : null, pending: lookupHref !== null && !done };
    }, [parsed, lookupHref, lookup, query]);

    useEffect(() => {
        inputRef.current?.focus();
    }, []);

    const sections = useMemo(
        () => pickerSections({ query, group, data: state.data, recents, paste }),
        [query, group, state.data, recents, paste],
    );
    const options = useMemo(() => flattenOptions(sections), [sections]);
    const optionIndex = useMemo(() => new Map(options.map((option, index) => [option.id, index])), [options]);
    const selectedKey = value ? linkKey(value) : null;

    /** A new list highlights its first option (the best match): the highlight belongs to one list. */
    const listKey = options.map((option) => option.id).join("|");
    const active = highlight.list === listKey ? highlight.index : 0;
    const setActive = (index: number) => setHighlight({ list: listKey, index });

    /** Keeps the highlighted option in view without moving focus. */
    useEffect(() => {
        const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
        node?.scrollIntoView({ block: "nearest" });
    }, [active]);

    const pick = (option: PickerOption) => {
        if (option.type === "external") {
            setExternal(query.trim() && looksLikeLink(query) ? query.trim() : "");
            return;
        }
        const link = optionLink(option);
        if (!link) return;
        const target =
            option.type === "target" || option.type === "parent" ? option.target : option.type === "paste" ? option.target : null;
        const described = target ?? describeLink(link, t);
        if (described) {
            rememberTargets([described]);
            add(described);
        }
        onPick(link, described);
    };

    const drill = (target: LinkTarget) => {
        const id = (target.link as { id?: number }).id;
        if (typeof id !== "number") return;
        setParent(id);
        setQuery("");
        inputRef.current?.focus();
    };

    const goUp = () => {
        const trail = state.data?.trail ?? [];
        const up = trail.length >= 2 ? (trail.at(-2)!.link as { id?: number }).id : null;
        setParent(typeof up === "number" ? up : null);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        const current = options[active];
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
                filter: FILTERS.indexOf(group),
                dir,
                queryEmpty: query.trim() === "",
                activeHasChildren: current?.type === "target" && current.drill,
                canGoUp: parent !== null,
            },
        );
        if (action.type === "none") return;
        event.preventDefault();
        switch (action.type) {
            case "move":
                setActive(action.active);
                break;
            case "pick":
                pick(options[action.index]!);
                break;
            case "filter":
                setGroup(FILTERS[action.filter]!);
                setParent(null);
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

    if (external !== null) {
        return (
            <ExternalForm
                initial={external}
                fill={fill}
                onBack={() => setExternal(null)}
                onUse={(link) =>
                    pick({ type: "paste", id: "x", link, target: null, external: true, insecure: false, pending: false })
                }
            />
        );
    }

    const activeId = options[active] ? `${listId}-${active}` : undefined;
    const loadingFirst = state.status === "loading" && !state.data && !pasting;
    const failed = state.status === "error" && !pasting;
    const onlyActions = !pasting && sections.every((section) => section.kind === "actions");
    const resultCount = options.filter((option) => option.type === "target").length;

    return (
        <div
            className={cn("flex min-h-0 flex-col", fill ? "h-full" : "h-[min(32rem,70dvh)] w-[min(26rem,calc(100vw-2rem))]")}
            data-testid="link-picker"
        >
            <div className="flex items-center gap-2 border-b border-divider px-3 py-2">
                <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <input
                    ref={inputRef}
                    type="search"
                    role="combobox"
                    aria-expanded="true"
                    aria-controls={listId}
                    aria-activedescendant={activeId}
                    aria-autocomplete="list"
                    aria-label={t("searchLabel")}
                    placeholder={t("searchPlaceholder")}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="go"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={onKeyDown}
                    className="h-10 min-w-0 flex-1 bg-transparent text-field text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
                    data-testid="link-picker-search"
                />
                {state.status === "loading" && state.data ? <Spinner className="size-4 text-muted-foreground" /> : null}
                {query ? (
                    <button
                        type="button"
                        tabIndex={-1}
                        aria-label={t("clear")}
                        onClick={() => {
                            setQuery("");
                            inputRef.current?.focus();
                        }}
                        className={cn(
                            "grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-muted",
                            FOCUS_RING,
                        )}
                    >
                        <X aria-hidden="true" className="size-4" />
                    </button>
                ) : null}
            </div>

            <div
                role="toolbar"
                aria-label={t("filters")}
                className="flex gap-1.5 overflow-x-auto border-b border-divider px-3 py-2 [scrollbar-width:none]"
            >
                {FILTERS.map((filter) => (
                    <button
                        key={filter}
                        type="button"
                        tabIndex={-1}
                        aria-pressed={group === filter}
                        onClick={() => {
                            setGroup(filter);
                            setParent(null);
                            inputRef.current?.focus();
                        }}
                        className={cn(chipClasses({ active: group === filter }), "h-7 px-2.5 text-caption")}
                        data-testid={`link-filter-${filter}`}
                    >
                        {t(`groups.${filter}`)}
                    </button>
                ))}
            </div>

            {state.data?.mode === "browse" && !pasting ? (
                <Breadcrumb trail={state.data.trail} onUp={goUp} onRoot={() => setParent(null)} onPick={(id) => setParent(id)} />
            ) : null}

            <p className="sr-only" aria-live="polite">
                {state.status === "ready" && query.trim() ? t("count", { count: resultCount }) : ""}
            </p>

            <ScrollArea className="min-h-0 flex-1" viewportRef={listRef} focusable={false} label={t("results")}>
                <div
                    id={listId}
                    role="listbox"
                    aria-label={t("results")}
                    className={cn("flex flex-col gap-1 p-1.5 transition-opacity", state.stale && !pasting && "opacity-60")}
                >
                    {loadingFirst ? <SkeletonRows /> : null}
                    {failed && !state.data ? (
                        <Message icon={<AlertTriangle className="size-5" />} title={t("error")}>
                            <Button size="sm" variant="outline" onClick={retry}>
                                {t("retry")}
                            </Button>
                        </Message>
                    ) : null}
                    {onlyActions && query.trim() && state.status === "ready" ? (
                        <Message icon={<SearchX className="size-5" />} title={t("nothing", { query: query.trim() })}>
                            <span className="text-caption text-muted-foreground">{t("nothingHint")}</span>
                        </Message>
                    ) : null}
                    {sections.map((section) => (
                        <div
                            key={section.kind}
                            role="group"
                            aria-labelledby={`${listId}-${section.kind}`}
                            className="flex flex-col"
                        >
                            <div
                                id={`${listId}-${section.kind}`}
                                className="px-2 pt-2 pb-1 text-caption font-bold text-muted-foreground"
                            >
                                {t(`sections.${section.kind}`)}
                            </div>
                            {section.options.map((option) => {
                                const index = optionIndex.get(option.id)!;
                                return (
                                    <OptionRow
                                        key={option.id}
                                        id={`${listId}-${index}`}
                                        index={index}
                                        option={option}
                                        active={index === active}
                                        selected={
                                            selectedKey !== null &&
                                            optionLink(option) !== null &&
                                            linkKey(optionLink(option)!) === selectedKey
                                        }
                                        dir={dir}
                                        onHover={() => setActive(index)}
                                        onPick={() => pick(option)}
                                        onDrill={
                                            option.type === "target" && option.drill ? () => drill(option.target) : undefined
                                        }
                                    />
                                );
                            })}
                        </div>
                    ))}
                </div>
            </ScrollArea>

            {!fill ? (
                <div className="flex items-center justify-between gap-2 border-t border-divider px-3 py-1.5 text-caption text-muted-foreground">
                    <span dir="ltr">{t("keys")}</span>
                </div>
            ) : null}
        </div>
    );
}

function SkeletonRows() {
    return (
        <div className="flex flex-col gap-1 p-1" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className="flex h-12 items-center gap-3 px-2">
                    <Skeleton className="size-9 shrink-0 rounded-control" />
                    <div className="flex flex-1 flex-col gap-1.5">
                        <Skeleton shape="line" className="w-2/3" />
                        <Skeleton shape="line" className="h-2 w-1/3" />
                    </div>
                </div>
            ))}
        </div>
    );
}

function Message({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
    return (
        <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">{icon}</span>
            <p className="text-body-sm font-bold text-foreground">{title}</p>
            {children}
        </div>
    );
}

function Breadcrumb({
    trail,
    onUp,
    onRoot,
    onPick,
}: {
    trail: LinkTarget[];
    onUp: () => void;
    onRoot: () => void;
    onPick: (id: number) => void;
}) {
    const t = useTranslations("composer.links");
    return (
        <nav aria-label={t("sections.tree")} className="flex items-center gap-1 border-b border-divider px-2 py-1.5 text-caption">
            {trail.length > 0 ? (
                <button
                    type="button"
                    tabIndex={-1}
                    onClick={onUp}
                    aria-label={t("back")}
                    className={cn("grid size-7 shrink-0 place-items-center rounded-full hover:bg-muted", FOCUS_RING)}
                >
                    <ArrowLeft aria-hidden="true" className="size-4 ltr:rotate-180" />
                </button>
            ) : null}
            <ol className="flex min-w-0 items-center gap-1 overflow-hidden">
                <li className="shrink-0">
                    <button type="button" tabIndex={-1} onClick={onRoot} className="rounded-control px-1.5 py-1 hover:bg-muted">
                        {t("allCategories")}
                    </button>
                </li>
                {trail.map((step) => (
                    <li key={step.key} className="flex min-w-0 items-center gap-1">
                        <ChevronRight aria-hidden="true" className="size-3 shrink-0 text-muted-foreground rtl:rotate-180" />
                        <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => onPick((step.link as { id: number }).id)}
                            className="truncate rounded-control px-1.5 py-1 font-bold hover:bg-muted"
                        >
                            {step.label}
                        </button>
                    </li>
                ))}
            </ol>
        </nav>
    );
}

/** The leading square: the target's thumbnail, else its kind glyph. */
export function TargetArt({
    target,
    kind,
    size = "md",
}: {
    target: LinkTarget | null;
    kind: LinkTarget["kind"];
    size?: "sm" | "md";
}) {
    const box = size === "md" ? "size-9" : "size-8";
    if (target?.thumbnail) {
        return (
            <span className={cn(box, "relative shrink-0 overflow-hidden rounded-control border border-divider bg-muted")}>
                {/* oxlint-disable-next-line nextjs/no-img-element -- editor-only thumbnail of the shop's own media URL; next/image remote patterns are per shop */}
                <img
                    src={target.thumbnail}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 size-full object-cover"
                />
            </span>
        );
    }
    return (
        <span className={cn(box, "grid shrink-0 place-items-center rounded-control bg-muted text-muted-foreground")}>
            <KindIcon kind={kind} className="size-4" />
        </span>
    );
}

function OptionRow({
    id,
    index,
    option,
    active,
    selected,
    dir,
    onHover,
    onPick,
    onDrill,
}: {
    id: string;
    index: number;
    option: PickerOption;
    active: boolean;
    selected: boolean;
    dir: "ltr" | "rtl";
    onHover: () => void;
    onPick: () => void;
    onDrill?: () => void;
}) {
    const t = useTranslations("composer.links");
    const body = optionBody(option, t);
    return (
        <div
            id={id}
            role="option"
            aria-selected={active}
            aria-current={selected || undefined}
            data-index={index}
            data-active={active || undefined}
            tabIndex={-1}
            onMouseMove={active ? undefined : onHover}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onPick}
            onKeyDown={(event) => {
                if (event.key === "Enter") onPick();
            }}
            className={cn(
                "group flex min-h-12 cursor-default items-center gap-3 rounded-control px-2 py-1.5 select-none",
                active ? "bg-muted" : "hover:bg-muted/60",
            )}
            data-testid="link-option"
        >
            {body.art}
            <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body-sm font-medium text-foreground">
                    <bdi>{body.title}</bdi>
                </span>
                {body.subtitle ? (
                    <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">{body.subtitle}</span>
                ) : null}
            </div>
            {body.badge}
            {selected ? <Check aria-label={t("selected")} className="size-4 shrink-0 text-accent-ink" /> : null}
            {active && !onDrill ? (
                <CornerDownLeft aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground pointer-coarse:hidden" />
            ) : null}
            {onDrill ? (
                <button
                    type="button"
                    tabIndex={-1}
                    aria-label={t("openChildren", { name: body.title })}
                    title={t("openChildren", { name: body.title })}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                        event.stopPropagation();
                        onDrill();
                    }}
                    className={cn(
                        "-me-1 grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-border",
                        FOCUS_RING,
                    )}
                >
                    <ChevronRight aria-hidden="true" className={cn("size-4", dir === "rtl" && "rotate-180")} />
                </button>
            ) : null}
        </div>
    );
}

type Translate = ReturnType<typeof useTranslations<"composer.links">>;

function secondaryLine(target: LinkTarget, t: Translate): ReactNode {
    const path = readablePath(target.path);
    return (
        <>
            <span className="shrink-0">{t(`kinds.${target.kind}`)}</span>
            {target.secondary && target.secondary !== target.path ? (
                <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">
                        <bdi>{target.secondary}</bdi>
                    </span>
                </>
            ) : path ? (
                <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate" dir="ltr">
                        {path}
                    </span>
                </>
            ) : null}
        </>
    );
}

function optionBody(
    option: PickerOption,
    t: Translate,
): { art: ReactNode; title: string; subtitle: ReactNode; badge?: ReactNode } {
    switch (option.type) {
        case "target":
            return {
                art: <TargetArt target={option.target} kind={option.target.kind} />,
                title: option.target.label,
                subtitle: secondaryLine(option.target, t),
                badge: option.target.published ? undefined : (
                    <span className="shrink-0 rounded-pill bg-warning-soft px-2 py-0.5 text-caption text-warning-ink">
                        {t("unpublished")}
                    </span>
                ),
            };
        case "parent":
            return {
                art: <TargetArt target={option.target} kind="category" />,
                title: t("thisCategory", { name: option.target.label }),
                subtitle: secondaryLine(option.target, t),
            };
        case "search":
            return {
                art: <TargetArt target={null} kind="search" />,
                title: t("searchShop", { query: option.query }),
                subtitle: <span dir="ltr">/search</span>,
            };
        case "external":
            return {
                art: (
                    <span className="grid size-9 shrink-0 place-items-center rounded-control bg-muted text-muted-foreground">
                        <Globe aria-hidden="true" className="size-4" />
                    </span>
                ),
                title: t("externalOption"),
                subtitle: <span dir="ltr">https://…</span>,
            };
        case "paste": {
            if (option.target) {
                return {
                    art: <TargetArt target={option.target} kind={option.target.kind} />,
                    title: option.target.label,
                    subtitle: secondaryLine(option.target, t),
                };
            }
            const described = describeLink(option.link, t);
            return {
                art: (
                    <span className="grid size-9 shrink-0 place-items-center rounded-control bg-muted text-muted-foreground">
                        {option.pending ? (
                            <Spinner className="size-4" />
                        ) : option.external ? (
                            <ExternalLink aria-hidden="true" className="size-4" />
                        ) : (
                            <KindIcon kind={option.link.kind} className="size-4" />
                        )}
                    </span>
                ),
                title: described?.label ?? "",
                subtitle: option.pending ? (
                    t("pasteLooking")
                ) : option.insecure ? (
                    <span className="flex items-center gap-1 text-warning-ink">
                        <AlertTriangle aria-hidden="true" className="size-3.5" />
                        {t.rich("insecure", { bdi: (chunks) => <bdi>{chunks}</bdi> })}
                    </span>
                ) : option.external ? (
                    t("pasteExternal")
                ) : (
                    t("pasteShop")
                ),
            };
        }
    }
}

/** The explicit "another site" step: a full address, https checked, http allowed with a warning. */
function ExternalForm({
    initial,
    fill,
    onBack,
    onUse,
}: {
    initial: string;
    fill: boolean;
    onBack: () => void;
    onUse: (link: LinkValue) => void;
}) {
    const t = useTranslations("composer.links");
    const id = useId();
    const [draft, setDraft] = useState(initial);
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        input.current?.focus();
    }, []);
    const parsed = draft.trim() ? parseLinkInput(draft) : null;
    const href =
        parsed && parsed.type === "link" && parsed.external
            ? normalizeExternal(parsed.link.kind === "url" ? parsed.link.href : "")
            : null;
    const invalid = draft.trim() !== "" && href === null;
    const submit = () => {
        if (href) onUse({ v: 1, kind: "url", href });
    };
    return (
        <form
            className={cn("flex flex-col gap-3 p-3", fill ? "h-full" : "h-[min(32rem,70dvh)] w-[min(26rem,calc(100vw-2rem))]")}
            onSubmit={(event) => {
                event.preventDefault();
                submit();
            }}
            data-testid="link-external"
        >
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    onClick={onBack}
                    aria-label={t("back")}
                    className={cn("grid size-8 place-items-center rounded-full hover:bg-muted", FOCUS_RING)}
                >
                    <ArrowLeft aria-hidden="true" className="size-4 ltr:rotate-180" />
                </button>
                <h3 className="text-body font-bold">{t("externalTitle")}</h3>
            </div>
            <label htmlFor={id} className="text-body-sm font-bold">
                {t("externalLabel")}
            </label>
            <input
                ref={input}
                id={id}
                type="url"
                inputMode="url"
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="done"
                placeholder={t("externalPlaceholder")}
                value={draft}
                aria-invalid={invalid || undefined}
                aria-describedby={`${id}-message`}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "Escape") {
                        event.preventDefault();
                        onBack();
                    }
                }}
                className={fieldClasses({ invalid, className: "h-11 text-start" })}
            />
            <p id={`${id}-message`} className={cn("min-h-5 text-caption", invalid ? "text-danger-ink" : "text-warning-ink")}>
                {invalid
                    ? t.rich("externalInvalid", { bdi: (chunks) => <bdi>{chunks}</bdi> })
                    : href && isInsecureHref(href)
                      ? t.rich("insecure", { bdi: (chunks) => <bdi>{chunks}</bdi> })
                      : null}
            </p>
            <Button type="submit" disabled={!href} className="self-end">
                {t("externalUse")}
            </Button>
        </form>
    );
}
