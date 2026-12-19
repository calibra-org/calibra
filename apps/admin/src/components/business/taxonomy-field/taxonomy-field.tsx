"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { MenuTriggerChevron } from "#/components/ui/menu-item";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { Plus } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useSheetNavigation } from "#/lib/sheets";
import { cn } from "#/lib/utils";
import { taxonomyDetailSheet } from "#/views/products/_taxonomy-shared/taxonomy-detail-sheet-definition";
import type { TaxonomyTarget } from "#/views/products/_taxonomy-shared/taxonomy-entity";

import { TaxonomyChip, type TaxonomyChipProps } from "./taxonomy-chip";
import {
    ancestorsOf,
    buildTaxonomyIndex,
    chipKeyAction,
    resolveTokens,
    type TaxonomyId,
    type TaxonomyNode,
} from "./taxonomy-model";
import { TaxonomyPicker } from "./taxonomy-picker";
import type { TaxonomySource } from "./taxonomy-sources";

/** Chips shown before «+N مورد دیگر» folds the rest. */
const COLLAPSE_AFTER = 12;

/**
 * A chip that opens its term's detail sheet (`?sheets=taxonomy.detail~<kind>:<id>`) over the page.
 * Only linked chips read the `?sheets=` stack, so a field inside a modal (linkToSheet off) needs no
 * URL state at all.
 */
function SheetLinkedChip({ target, ...props }: TaxonomyChipProps & { target: TaxonomyTarget }) {
    const open = taxonomyDetailSheet.useOpen();
    const nav = useSheetNavigation();
    return <TaxonomyChip {...props} href={nav.href(taxonomyDetailSheet.entry(target))} onOpen={() => open(target)} />;
}

/** «افزودن» for many, «انتخاب» for an empty single value, «تغییر» once it holds one. */
function triggerVerb(multi: boolean, count: number): "add" | "choose" | "change" {
    if (multi) return "add";
    return count === 0 ? "choose" : "change";
}

export interface TaxonomyFieldCommon {
    source: TaxonomySource;
    /** The visible label («دسته‌بندی‌ها»). */
    label: ReactNode;
    /** The host already titles the field (a card named «برچسب‌ها»): keep the label for screen readers only. */
    labelHidden?: boolean;
    /**
     * With `labelHidden`: no header at all, never the count or «پاک کردن همه» (a dense inspector whose
     * group summary already counts the terms; each chip still removes itself). The add button is
     * then a dashed chip of the chips' own height, sitting in their row on the same start edge.
     */
    quiet?: boolean;
    /** The muted line shown while nothing is chosen; defaults to the kind's helper. Pass `null` for none. */
    emptyHint?: ReactNode;
    /** A filter-like value (a coupon or collection rule) where empty means "all": the hint says so. */
    emptyMeansAll?: boolean;
    /** Overrides the add button's text («افزودن دسته‌بندی»). */
    addLabel?: string;
    disabled?: boolean;
    /** Chips link to the term's detail sheet (default). Turn off inside a modal dialog or sheet. */
    linkToSheet?: boolean;
    /** Offer inline create when the source supports it (default). */
    creatable?: boolean;
    /** Show the parents in each chip (categories; default true). */
    showPath?: boolean;
    /** The add button's id, for a host `<label htmlFor>` or a form error focus. */
    id?: string;
    className?: string;
    /**
     * The primary term among several (a post's breadcrumb category): with `onPrimaryChange`, each
     * chip gets a star once two or more are chosen, filled on the primary one.
     */
    primaryId?: TaxonomyId | null;
    onPrimaryChange?: (id: TaxonomyId) => void;
    /** `data-testid` prefix of each star (the term id follows). */
    primaryTestIdPrefix?: string;
}

export type TaxonomyFieldProps = TaxonomyFieldCommon &
    (
        | { mode?: "multiple"; value: readonly TaxonomyId[]; onChange: (next: TaxonomyId[]) => void }
        | { mode: "single"; value: TaxonomyId | null; onChange: (next: TaxonomyId | null) => void }
    );

/**
 * The one way the admin assigns terms (categories, a brand, tags, customer tags) to a record: a
 * labelled row of chips with a count and «پاک کردن همه» in the header, a picker to add more
 * ({@link TaxonomyPicker}), inline create, free entry for tags (Enter, a comma or a pasted list),
 * chips that show their path and open the term's detail sheet, skeleton chips while names load, a
 * hint when empty and a polite live region that says what was added or removed. Selection is
 * controlled (`value` / `onChange`), so it binds to react-hook-form through a `Controller` and saves
 * the same ids the old pickers sent.
 */
export function TaxonomyField(props: TaxonomyFieldProps) {
    const {
        source,
        label,
        labelHidden = false,
        quiet = false,
        emptyHint,
        emptyMeansAll = false,
        addLabel,
        disabled = false,
        linkToSheet = true,
        creatable = true,
        showPath = true,
        id,
        className,
        primaryId = null,
        onPrimaryChange,
        primaryTestIdPrefix = "taxonomy-primary-",
    } = props;
    const t = useTranslations("TaxonomyField");
    const locale = useLocale() as Locale;
    const multi = props.mode !== "single";
    const ids = useMemo<TaxonomyId[]>(() => {
        if (props.mode === "single") return props.value === null ? [] : [props.value];
        return [...props.value];
    }, [props.mode, props.value]);
    const labelId = useId();
    const listRef = useRef<HTMLUListElement>(null);
    const fieldRef = useRef<HTMLFieldSetElement>(null);
    const pendingFocus = useRef<number | null>(null);
    const [created, setCreated] = useState<TaxonomyNode[]>([]);
    const [expanded, setExpanded] = useState(false);
    const [announcement, setAnnouncement] = useState("");

    const index = useMemo(() => buildTaxonomyIndex([...source.nodes, ...created]), [source.nodes, created]);
    const nameOf = (termId: TaxonomyId) => index.byId.get(termId)?.name ?? t("unknown");

    const commit = (next: TaxonomyId[], message: string) => {
        setAnnouncement(message);
        if (props.mode === "single") props.onChange(next.at(-1) ?? null);
        else props.onChange(next);
    };
    const add = (termId: TaxonomyId, name = nameOf(termId)) =>
        commit(multi ? [...ids.filter((existing) => existing !== termId), termId] : [termId], t("added", { name }));
    const remove = (termId: TaxonomyId) =>
        commit(
            ids.filter((existing) => existing !== termId),
            t("removed", { name: nameOf(termId) }),
        );

    const createTerm = async (name: string): Promise<TaxonomyNode | null> => {
        if (source.create === undefined) return null;
        try {
            const node = await source.create(name);
            setCreated((current) => [...current, node]);
            return node;
        } catch {
            toast.add({ title: t("createFailed", { name }), data: { tone: "error" } });
            return null;
        }
    };
    const canCreate = creatable && source.create !== undefined;
    const onCreate = canCreate
        ? async (name: string) => {
              const node = await createTerm(name);
              if (node !== null) add(node.id, node.name);
          }
        : undefined;
    const onTokens =
        (source.kind === "tag" || source.kind === "post_tag") && multi
            ? async (names: string[]) => {
                  /** One commit for the whole list: existing terms first, then each new one as it is created. */
                  const plan = resolveTokens(index, names, ids);
                  const next = [...ids, ...plan.add];
                  const added = plan.add.map((termId) => nameOf(termId));
                  if (canCreate) {
                      for (const name of plan.create) {
                          const node = await createTerm(name);
                          if (node !== null && !next.includes(node.id)) {
                              next.push(node.id);
                              added.push(node.name);
                          }
                      }
                  }
                  if (added.length > 0) commit(next, t("added", { name: added.join("، ") }));
              }
            : undefined;

    /** After a keyboard removal, move focus to the chip that took its place (or the add button). */
    useLayoutEffect(() => {
        if (pendingFocus.current === null) return;
        const targets = listRef.current?.querySelectorAll<HTMLElement>("[data-chip-focus]") ?? [];
        const target = targets[Math.min(pendingFocus.current, targets.length - 1)];
        pendingFocus.current = null;
        (target ?? fieldRef.current?.querySelector<HTMLElement>("[data-taxonomy-add]"))?.focus();
    });

    const onChipKey = (position: number, count: number) => (event: KeyboardEvent<HTMLElement>) => {
        const dir = getComputedStyle(event.currentTarget).direction === "rtl" ? "rtl" : "ltr";
        const action = chipKeyAction(event.key, position, count, dir);
        if (action.type === "none") return;
        event.preventDefault();
        if (action.type === "focus") {
            listRef.current?.querySelectorAll<HTMLElement>("[data-chip-focus]")[action.index]?.focus();
            return;
        }
        const termId = visible[action.index];
        if (termId === undefined || disabled) return;
        pendingFocus.current = action.focus;
        remove(termId);
    };

    const loadingNames = source.isPending && ids.some((termId) => !index.byId.has(termId));
    const collapsed = !expanded && ids.length > COLLAPSE_AFTER + 2;
    const visible = collapsed ? ids.slice(0, COLLAPSE_AFTER) : ids;
    const hint = emptyHint === undefined ? t(`${emptyMeansAll ? "anyHint" : "hint"}.${source.kind}`) : emptyHint;
    const triggerText = addLabel ?? t(`${triggerVerb(multi, ids.length)}.${source.kind}`);

    const picker = disabled ? null : (
        <TaxonomyPicker
            source={source}
            extraNodes={created}
            mode={multi ? "multiple" : "single"}
            selected={ids}
            onToggle={(termId) => {
                if (ids.includes(termId)) remove(termId);
                else add(termId);
            }}
            onPick={(termId) => {
                if (termId === null) commit([], t("cleared"));
                else add(termId);
            }}
            onCreate={onTokens === undefined ? onCreate : undefined}
            onTokens={onTokens}
            renderTrigger={(triggerProps) => (
                <Button
                    {...triggerProps}
                    data-taxonomy-add=""
                    id={id}
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-describedby={labelId}
                    className={cn(
                        "text-muted-foreground hover:text-foreground data-[popup-open]:text-foreground",
                        quiet &&
                            "h-6 gap-1 rounded-md border border-border-strong border-dashed px-2 text-meta hover:border-solid hover:bg-accent data-[popup-open]:border-solid data-[popup-open]:bg-accent [&_svg]:size-3",
                    )}
                >
                    {multi || ids.length === 0 ? <Plus aria-hidden="true" /> : null}
                    {triggerText}
                    {multi ? null : <MenuTriggerChevron className="size-3" />}
                </Button>
            )}
        />
    );

    /** A hidden label with at most one term leaves the header nothing to show: no count, no «پاک کردن همه». */
    const headerHidden = labelHidden && (quiet || ids.length < 2);

    return (
        <fieldset
            ref={fieldRef}
            aria-labelledby={labelId}
            data-slot="taxonomy-field"
            className={cn("m-0 flex min-w-0 flex-col gap-2 border-0 p-0", className)}
        >
            <div className={cn("flex min-h-5 items-center gap-2", headerHidden && "contents")}>
                <span id={labelId} className={cn("font-medium text-foreground text-ui", labelHidden && "sr-only")}>
                    {label}
                </span>
                {multi && ids.length > 0 && !headerHidden ? (
                    <span className="inline-flex h-4.5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 font-semibold text-micro text-muted-foreground tabular-nums">
                        <span aria-hidden="true">{formatNumber(ids.length, locale)}</span>
                        <span className="sr-only">{t("count", { count: ids.length })}</span>
                    </span>
                ) : null}
                {multi && ids.length > 1 && !disabled && !headerHidden ? (
                    <button
                        type="button"
                        onClick={() => {
                            pendingFocus.current = 0;
                            commit([], t("cleared"));
                        }}
                        className="ms-auto rounded-sm text-meta text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                        {t("clearAll")}
                    </button>
                ) : null}
            </div>
            {loadingNames ? (
                <div aria-busy="true" className="flex flex-wrap items-center gap-1.5">
                    {ids.slice(0, 8).map((termId, position) => (
                        <Skeleton
                            key={String(termId)}
                            className={cn("h-6 rounded-md", ["w-20", "w-28", "w-16", "w-24"][position % 4])}
                        />
                    ))}
                </div>
            ) : ids.length === 0 ? (
                <div className="flex flex-col items-start gap-1.5">
                    {hint !== null ? <p className="text-meta text-muted-foreground">{hint}</p> : null}
                    {picker}
                </div>
            ) : (
                <ul ref={listRef} aria-labelledby={labelId} className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {visible.map((termId, position) => {
                        const node = index.byId.get(termId);
                        const name = node?.name ?? t("unknown");
                        const ancestors =
                            showPath && node !== undefined ? ancestorsOf(index, termId).map((ancestor) => ancestor.name) : [];
                        const sheetKind = linkToSheet && node !== undefined ? source.sheetKind : undefined;
                        const chip: TaxonomyChipProps = {
                            name,
                            ancestors,
                            imageUrl: node?.imageUrl,
                            unknown: node === undefined,
                            openLabel: t("open", { name: [...ancestors, name].join(" › ") }),
                            onRemove: disabled ? undefined : () => remove(termId),
                            removeLabel: t("remove", { name }),
                            onKeyDown: onChipKey(position, visible.length),
                            controlsVisible: quiet,
                            ...(onPrimaryChange !== undefined && ids.length > 1 && !disabled
                                ? {
                                      primary: termId === primaryId,
                                      onMakePrimary: () => onPrimaryChange(termId),
                                      primaryHint: t("primaryHint"),
                                      makePrimaryLabel: t("makePrimary", { name }),
                                      primaryTestId: `${primaryTestIdPrefix}${termId}`,
                                  }
                                : {}),
                        };
                        return sheetKind === undefined ? (
                            <TaxonomyChip key={String(termId)} {...chip} />
                        ) : (
                            <SheetLinkedChip key={String(termId)} target={{ kind: sheetKind, id: Number(termId) }} {...chip} />
                        );
                    })}
                    {collapsed ? (
                        <li>
                            <Button type="button" variant="ghost" size="xs" onClick={() => setExpanded(true)}>
                                {t("showAll", { count: ids.length - COLLAPSE_AFTER })}
                            </Button>
                        </li>
                    ) : null}
                    {expanded && ids.length > COLLAPSE_AFTER + 2 ? (
                        <li>
                            <Button type="button" variant="ghost" size="xs" onClick={() => setExpanded(false)}>
                                {t("showLess")}
                            </Button>
                        </li>
                    ) : null}
                    {picker === null ? null : <li className="contents">{picker}</li>}
                </ul>
            )}
            <span aria-live="polite" className="sr-only">
                {announcement}
            </span>
        </fieldset>
    );
}
