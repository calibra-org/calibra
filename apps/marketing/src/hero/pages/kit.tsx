import { toPersianDigits } from "@raayti/shared/digits";
import type { ReactNode } from "react";

import { FLIPPED, PAGE_ICONS, type PageGlyph } from "#/icons/page-glyphs";
import { money, num } from "#/mocks/dashboard-format";
import { RIAL_PER_TOMAN } from "#/mocks/demo-shop";
import { IsolatedText } from "#/mocks/isolated-text";

/**
 * The admin's page parts for the hero's lazy pages (`hero-nav.tsx` loads one per sidebar row), with
 * every class string copied from its source (`.claude/research/hero-pages` names them): the page
 * header, count tabs, the data-grid toolbar, table and pager, the status pill, KPI tile, card,
 * switch and segmented control. These modules load in the browser, so classes are written out by
 * hand (no `cn`, no `tailwind-merge` in the chunk), and nothing is focusable: the page view sits
 * under `aria-hidden`, and the sidebar is the frame's only control. Hover tints stay, so the mock
 * answers the pointer like the panel does.
 */

/** A Toman amount from the demo's whole-Toman figures, through the admin's money format. */
export const toman = (value: number) => money(value * RIAL_PER_TOMAN);

/** Toman digits without the unit, for the money cell that sets «تومان» in its own muted span. */
export const tomanDigits = (value: number) => toman(value).replace(/\s*تومان$/, "");

/** An Iranian mobile in the admin's grouping, Persian digits, left to right. */
export function Phone({ value }: { value: string }) {
    return (
        <span dir="ltr" className="tabular-nums">
            {toPersianDigits(value)}
        </span>
    );
}

export { IsolatedText, num };

/** One icon at the admin's defaults (lucide's 2px stroke); the class sets its size and colour. */
export function Icon({ name, className }: { name: PageGlyph; className?: string }) {
    const Glyph = PAGE_ICONS[name];
    return <Glyph aria-hidden="true" data-rtl-flip={FLIPPED.has(name) ? "" : undefined} className={className} />;
}

/* ----------------------------------------------------------------------------------------------- */
/*  Shell                                                                                            */
/* ----------------------------------------------------------------------------------------------- */

/**
 * The shell's `<main>` padding (`px-4 py-5`) around a page. `fill` is the admin's `<Page fill>`: the
 * page takes the frame's height and its list card the rest, clipping rows at its foot the way the
 * real table scrolls inside its card. A document page (analytics, design, settings) clips at the
 * frame's foot instead.
 */
export function Page({ children, gap = "gap-3" }: { children: ReactNode; gap?: string }) {
    return <div className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden px-4 py-5 ${gap}`}>{children}</div>;
}

/** `components/PageHeader.tsx`: title (with the optional help mark), subtitle, then the actions, primary last. */
export function PageHeader({
    title,
    subtitle,
    help = false,
    children,
}: {
    title: string;
    subtitle?: ReactNode;
    help?: boolean;
    children?: ReactNode;
}) {
    return (
        <div
            className={`flex min-h-8 shrink-0 flex-wrap justify-between gap-x-4 gap-y-2 ${subtitle === undefined ? "items-center" : "items-start"}`}
        >
            <div className="flex min-w-0 max-w-full flex-col gap-0.5">
                <div className="flex min-h-7 min-w-0 items-center gap-x-2">
                    <span className="min-w-0 font-semibold text-foreground-heading text-page">{title}</span>
                    {help && <Icon name="info" className="ms-1 size-4 shrink-0 text-muted-foreground" />}
                </div>
                {subtitle !== undefined && <span className="text-muted-foreground text-ui">{subtitle}</span>}
            </div>
            {children !== undefined && <div className="flex flex-wrap items-center gap-2">{children}</div>}
        </div>
    );
}

/* ----------------------------------------------------------------------------------------------- */
/*  Buttons                                                                                          */
/* ----------------------------------------------------------------------------------------------- */

const BUTTON_BASE =
    "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-md font-medium text-ui transition-colors duration-150 hover:duration-0 [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0";

const BUTTON_VARIANT = {
    primary: "bg-primary text-primary-foreground hover:bg-primary-hover",
    secondary: "bg-secondary text-secondary-foreground hover:bg-secondary-hover",
    outline: "border border-border-strong bg-card text-foreground hover:bg-accent",
    ghost: "text-foreground hover:bg-accent",
    disabled: "border border-border-strong bg-card text-disabled",
} as const;

const BUTTON_SIZE = {
    xs: "h-6 gap-1 px-2 text-meta [&_svg:not([class*='size-'])]:size-3.5",
    sm: "h-7 gap-1.5 px-2.5 has-[>svg]:px-2",
    "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3.5",
    "icon-sm": "size-7",
} as const;

export type ButtonVariant = keyof typeof BUTTON_VARIANT;

/** A panel-kit button (`button.variants.ts`), drawn as a span. */
export function Btn({
    variant = "outline",
    size = "sm",
    icon,
    trailing,
    className = "",
    children,
}: {
    variant?: ButtonVariant;
    size?: keyof typeof BUTTON_SIZE;
    icon?: PageGlyph;
    trailing?: PageGlyph;
    className?: string;
    children?: ReactNode;
}) {
    return (
        <span className={`${BUTTON_BASE} ${BUTTON_VARIANT[variant]} ${BUTTON_SIZE[size]} ${className}`}>
            {icon !== undefined && <Icon name={icon} />}
            {children}
            {trailing !== undefined && <Icon name={trailing} className="size-3.5 text-faint" />}
        </span>
    );
}

/** The page's one primary action: `Plus` + label. */
export const Primary = ({ children, icon = "plus" }: { children: ReactNode; icon?: PageGlyph }) => (
    <Btn variant="primary" icon={icon}>
        {children}
    </Btn>
);

/** The overflow `…` (`IconButton size="sm"`, the secondary look). */
export const Overflow = () => <Btn variant="secondary" size="icon-sm" icon="more" />;

/* ----------------------------------------------------------------------------------------------- */
/*  Tabs and toolbar                                                                                 */
/* ----------------------------------------------------------------------------------------------- */

export type TabSpec = readonly [label: string, count?: number];

const TAB = "relative inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 py-1 font-medium text-ui";
const TAB_ON = "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-foreground";
const TAB_OFF = "text-muted-foreground hover:text-foreground";

function TabRow({ tabs }: { tabs: readonly TabSpec[] }) {
    return (
        <div className="flex min-h-8 min-w-0 flex-1 items-center gap-1 overflow-hidden">
            {tabs.map(([label, count], index) => (
                <span key={label} className={`${TAB} ${index === 0 ? TAB_ON : TAB_OFF}`}>
                    {label}
                    {count !== undefined && (
                        <span className="inline-block min-w-4 shrink-0 text-center text-faint text-micro tabular-nums">
                            {num(count)}
                        </span>
                    )}
                </span>
            ))}
        </div>
    );
}

/**
 * The page's count tabs (`CountTabs` in `PageTabsBar`): line tabs with their counts, the first one
 * active, on the rule that runs the width of `<main>` (`bleed-rule`).
 */
export function CountTabs({ tabs, trailing }: { tabs: readonly TabSpec[]; trailing?: ReactNode }) {
    return (
        <div className="-mx-4 flex min-w-0 shrink-0 items-end gap-3 border-border border-b px-4">
            <TabRow tabs={tabs} />
            {trailing !== undefined && <div className="flex shrink-0 items-center pb-0.5">{trailing}</div>}
        </div>
    );
}

/** The same tabs inside a workbench card (`CARD_TABS_RULE`). */
export function CardTabs({ tabs }: { tabs: readonly TabSpec[] }) {
    return (
        <div className="-mx-3 flex border-border border-b px-3">
            <TabRow tabs={tabs} />
        </div>
    );
}

/** `components/ui/search-field.tsx` at rest: the placeholder in `text-faint`, the glyph at the start. */
export function Search({ placeholder, width = "w-72" }: { placeholder: string; width?: string }) {
    return (
        <span
            className={`relative flex h-7 min-w-0 shrink items-center rounded-md border border-input bg-field ps-8 pe-2.5 text-faint text-ui ${width}`}
        >
            <Icon name="search" className="absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <span className="truncate">
                <IsolatedText text={placeholder} />
            </span>
        </span>
    );
}

const FIELD_CHIP = "inline-flex h-7 shrink-0 items-center gap-2 rounded-md border border-input bg-field px-2.5 text-ui";

/** The filter-panel trigger, «فیلتر». */
export const FilterButton = () => (
    <span className={FIELD_CHIP}>
        <Icon name="filter" className="size-3.5" />
        فیلتر
    </span>
);

/** A date filter chip, dashed until it is set. */
export const DateChip = ({ label }: { label: string }) => (
    <span className={`${FIELD_CHIP} border-dashed`}>
        <Icon name="calendar" className="size-3.5" />
        {label}
    </span>
);

/** A select trigger at rest (`h-7`, filled), with its leading glyph. */
export const SelectChip = ({ icon, label, width = "" }: { icon?: PageGlyph; label: string; width?: string }) => (
    <span className={`${FIELD_CHIP} ${width}`}>
        {icon !== undefined && <Icon name={icon} className="size-3.5 text-muted-foreground" />}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <Icon name="chevronDown" className="size-3.5 text-faint" />
    </span>
);

/**
 * `DataTableToolbar`: search, «فیلتر», the date chips, then «نمایش» and refresh at the inline end.
 */
export function Toolbar({
    search,
    filter = true,
    dates = [],
    end = true,
}: {
    search: string;
    filter?: boolean;
    dates?: readonly string[];
    end?: boolean;
}) {
    return (
        <div className="flex shrink-0 items-center gap-2">
            <Search placeholder={search} />
            {filter && <FilterButton />}
            {dates.map((label) => (
                <DateChip key={label} label={label} />
            ))}
            {end && (
                <span className="ms-auto flex items-center gap-1.5">
                    <Btn variant="ghost" icon="sliders" className="px-2 text-muted-foreground">
                        نمایش
                    </Btn>
                    <Btn variant="ghost" size="icon-sm" icon="refresh" className="text-muted-foreground" />
                </span>
            )}
        </div>
    );
}

/* ----------------------------------------------------------------------------------------------- */
/*  Table                                                                                            */
/* ----------------------------------------------------------------------------------------------- */

export interface Column {
    label?: string;
    /** Width in px (`table-fixed`); the rest share what is left. */
    width?: number;
    /** `down`: the default sort, its arrow shown. */
    sort?: "down" | "up";
    end?: boolean;
    /** The cell's own extra classes. */
    className?: string;
}

/** The panel-kit Checkbox at rest. */
export const Checkbox = () => (
    <span className="inline-grid size-4 shrink-0 place-items-center rounded-sm border border-input bg-field align-middle" />
);

/** The row's always-visible `…` trigger (`data-table-row-actions.tsx`). */
export const RowMore = () => <Btn variant="ghost" size="icon-sm" icon="more" className="text-muted-foreground" />;

const TH =
    "hx-th relative h-10 overflow-hidden whitespace-nowrap px-3 py-0 text-start align-middle font-medium text-meta text-muted-foreground first:ps-4 last:pe-4";
const TD = "relative overflow-hidden whitespace-nowrap px-3 py-1 align-middle first:ps-4 last:pe-4";

/**
 * The admin's table: the tinted header band, one- or two-line rows (`h-11` / `h-14`) on hairlines,
 * the row tint under the pointer. `select` adds the pinned checkbox column, `more` the trailing `…`.
 */
export function Table({
    columns,
    rows,
    tall = true,
    select = false,
    more = false,
}: {
    columns: readonly Column[];
    rows: readonly (readonly ReactNode[])[];
    tall?: boolean;
    select?: boolean;
    more?: boolean;
}) {
    const cols: Column[] = [
        ...(select ? [{ width: 44, className: "!px-2 text-center" }] : []),
        ...columns,
        ...(more ? [{ width: 56, end: true }] : []),
    ];
    return (
        <table className="w-full min-w-full table-fixed border-collapse text-ui">
            <colgroup>
                {cols.map((col, index) => (
                    <col key={index} style={col.width === undefined ? undefined : { width: col.width }} />
                ))}
            </colgroup>
            <thead>
                <tr>
                    {cols.map((col, index) => (
                        <th key={index} className={`${TH} ${col.end === true ? "text-end" : ""} ${col.className ?? ""}`}>
                            {select && index === 0 ? (
                                <Checkbox />
                            ) : (
                                <span
                                    className={`inline-flex max-w-full items-center gap-1 ${col.sort === undefined ? "" : "text-foreground"}`}
                                >
                                    <span className="min-w-0 truncate">{col.label}</span>
                                    {col.sort !== undefined && (
                                        <Icon
                                            name="arrowDown"
                                            className={`size-3.5 shrink-0 ${col.sort === "up" ? "rotate-180" : ""}`}
                                        />
                                    )}
                                </span>
                            )}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {rows.map((cells, row) => (
                    <tr
                        key={row}
                        className={`group/row border-border-subtle border-b bg-card transition-colors duration-150 last:border-b-0 hover:bg-accent hover:duration-0 ${tall ? "h-14" : "h-11"}`}
                    >
                        {select && (
                            <td className={`${TD} !px-2 text-center`}>
                                <Checkbox />
                            </td>
                        )}
                        {cells.map((cell, index) => (
                            <td
                                key={index}
                                className={`${TD} ${columns[index]?.end === true ? "text-end" : ""} ${columns[index]?.className ?? ""}`}
                            >
                                {cell}
                            </td>
                        ))}
                        {more && (
                            <td className={`${TD} text-end`}>
                                <RowMore />
                            </td>
                        )}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

/** The data-grid's card: the table fills it and clips, the pager stays at its foot. */
export function GridCard({ children, pager }: { children: ReactNode; pager?: ReactNode }) {
    return (
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card">
            <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
            {pager}
        </div>
    );
}

/** `data-table-pagination.tsx`: the range and page size at the start, the page and the four steps at the end. */
export function Pager({ size, total }: { size: number; total: number }) {
    const pages = Math.ceil(total / size);
    return (
        <div className="flex shrink-0 items-center justify-between gap-3 border-border border-t bg-card px-4 py-3 text-muted-foreground text-xs">
            <div className="flex items-center gap-4">
                <span>
                    نمایش {num(1)}–{num(size)} از {num(total)}
                </span>
                <span className="flex items-center gap-2">
                    تعداد در هر صفحه
                    <span className="inline-flex h-7 w-20 items-center justify-between gap-1 rounded-md border border-input bg-field px-2 text-foreground text-xs">
                        {num(size)}
                        <Icon name="chevronDown" className="size-3.5 text-faint" />
                    </span>
                </span>
            </div>
            <div className="flex items-center gap-1">
                <span className="me-2 font-medium text-foreground">
                    صفحه {num(1)} از {num(pages)}
                </span>
                {(["chevronsLeft", "chevronStart", "chevronEnd", "chevronsRight"] as const).map((glyph, index) => (
                    <Btn key={glyph} variant="ghost" size="icon-sm" icon={glyph} className={index < 2 ? "text-disabled" : ""} />
                ))}
            </div>
        </div>
    );
}

/* ----------------------------------------------------------------------------------------------- */
/*  Cells                                                                                            */
/* ----------------------------------------------------------------------------------------------- */

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

const PILL: Record<Tone, string> = {
    neutral: "bg-secondary text-muted-foreground",
    info: "bg-info-subtle text-info",
    success: "bg-success-subtle text-success",
    warning: "bg-warning-subtle text-warning",
    danger: "bg-danger-subtle text-danger",
};

const DOT: Record<Tone, string> = {
    neutral: "before:bg-control",
    info: "before:bg-info-dot",
    success: "before:bg-success-dot",
    warning: "before:bg-warning-dot",
    danger: "before:bg-danger-dot",
};

/** `components/StatusBadge.tsx`; `dot={false}` is the attention pill. */
export function Badge({ tone, dot = true, children }: { tone: Tone; dot?: boolean; children: ReactNode }) {
    return (
        <span
            className={`inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full px-2 font-medium text-meta ${PILL[tone]} ${
                dot ? `before:size-1.5 before:shrink-0 before:rounded-full before:content-[''] ${DOT[tone]}` : ""
            }`}
        >
            {children}
        </span>
    );
}

/** The neutral inline label (`bg-secondary`, square-ish). */
export const Label = ({ children }: { children: ReactNode }) => (
    <span className="inline-flex h-5 shrink-0 items-center rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground">
        {children}
    </span>
);

/** Two lines: the value over its muted secondary line (`SECONDARY_LINE_CLASS`). */
export function Stack({ top, bottom, strong = false }: { top: ReactNode; bottom?: ReactNode; strong?: boolean }) {
    return (
        <span className="flex min-w-0 flex-col">
            <span className={`truncate text-foreground text-ui ${strong ? "font-medium" : ""}`}>{top}</span>
            {bottom !== undefined && <span className="block truncate text-meta text-muted-foreground">{bottom}</span>}
        </span>
    );
}

/** `DataGridCellId`: `#۱۰۴۲`, semibold, over an optional line. */
export const IdCell = ({ id, bottom }: { id: string; bottom?: ReactNode }) => (
    <span className="flex min-w-0 flex-col">
        <span className="truncate font-semibold text-foreground text-ui tabular-nums">{id}</span>
        {bottom !== undefined && <span className="truncate text-meta text-muted-foreground tabular-nums">{bottom}</span>}
    </span>
);

/** `DataGridCellDate`: a relative day (or a date), the time under it when given. */
export const DateCell = ({ day, time }: { day: string; time?: string }) => (
    <span className="flex min-w-0 flex-col text-muted-foreground tabular-nums">
        <span className="truncate text-ui">{day}</span>
        {time !== undefined && <span className="truncate text-meta">{toPersianDigits(time)}</span>}
    </span>
);

/** `DataGridCellMoney`: digits, the muted unit; `anchor` for the row's headline sum; `compareAt` strikes the old price. */
export function MoneyCell({
    value,
    anchor = false,
    bottom,
    compareAt,
}: {
    value: number;
    anchor?: boolean;
    bottom?: ReactNode;
    compareAt?: number;
}) {
    return (
        <span className="flex min-w-0 flex-col">
            <span className={`truncate text-foreground text-ui tabular-nums ${anchor ? "font-medium" : ""}`}>
                {tomanDigits(value)}
                <span className="ms-1 font-normal text-muted-foreground">تومان</span>
            </span>
            {compareAt !== undefined && (
                <span className="truncate text-meta text-muted-foreground tabular-nums">
                    <span className="line-through">{tomanDigits(compareAt)}</span>{" "}
                    <span className="font-medium text-foreground">{num(Math.round((1 - value / compareAt) * 100))}٪</span>
                </span>
            )}
            {bottom !== undefined && <span className="truncate text-meta text-muted-foreground">{bottom}</span>}
        </span>
    );
}

/** `DataGridCellCount`: tabular, medium (muted at zero), with an optional muted unit. */
export const Count = ({ value, unit, emphasis = true }: { value: number; unit?: string; emphasis?: boolean }) => (
    <span
        className={`text-ui tabular-nums ${value === 0 ? "text-muted-foreground" : "text-foreground"} ${emphasis ? "font-medium" : ""}`}
    >
        {num(value)}
        {unit !== undefined && <span className="ms-1 font-normal text-muted-foreground">{unit}</span>}
    </span>
);

/** `DataGridCellAvatar`: the initial on `bg-muted`. */
export const Avatar = ({ name, size = "size-7" }: { name: string; size?: string }) => (
    <span className={`grid shrink-0 place-items-center rounded-full bg-muted font-bold text-meta text-muted-foreground ${size}`}>
        {name.charAt(0)}
    </span>
);

/** `DataGridCellImage`: the photo when there is one (lazy, decorative), else the placeholder glyph. */
export const Thumb = ({
    icon = "package",
    size = "size-8",
    src,
}: {
    icon?: PageGlyph;
    size?: string;
    src?: string | undefined;
}) => (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-md bg-inset ring-1 ring-border-subtle ${size}`}>
        {src === undefined ? (
            <Icon name={icon} className="size-3.5 text-faint" />
        ) : (
            // oxlint-disable-next-line nextjs/no-img-element -- a fixed-size decorative thumb inside an inert mock; next/image's loader adds bytes for no visible gain
            <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
        )}
    </span>
);

/** `DataGridCellEntity`: media, then the name over its secondary line. */
export function Entity({
    media,
    name,
    bottom,
    strong = true,
    chip,
}: {
    media?: ReactNode;
    name: string;
    bottom?: ReactNode;
    strong?: boolean;
    chip?: string;
}) {
    return (
        <span className="flex min-w-0 items-center gap-2.5">
            {media}
            <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                    <span className={`truncate text-foreground text-ui ${strong ? "font-medium" : ""}`}>
                        <IsolatedText text={name} />
                    </span>
                    {chip !== undefined && <Label>{chip}</Label>}
                </span>
                {bottom !== undefined && <span className="block truncate text-meta text-muted-foreground">{bottom}</span>}
            </span>
        </span>
    );
}

/** A slug or path, left to right and muted (`SlugChip`). */
export const Slug = ({ value }: { value: string }) => (
    <bdi dir="ltr" lang="en" className="inline-block max-w-full truncate align-middle text-meta text-muted-foreground">
        {value}
    </bdi>
);

/** `CodeChip`: a mono, left-to-right code on `bg-muted`. */
export const Code = ({ value, strong = true }: { value: string; strong?: boolean }) => (
    <code
        dir="ltr"
        className={`inline-block h-5 max-w-40 truncate rounded-sm bg-muted px-1.5 font-mono text-meta leading-5 ${strong ? "font-medium text-foreground" : "text-muted-foreground"}`}
    >
        {value}
    </code>
);

/** `DataGridCellMeter`: «۳۴ از ۵۰» over a thin bar, or the count over «بدون سقف». */
export function Meter({ used, cap, note, tone = "bg-control" }: { used: number; cap?: number; note?: string; tone?: string }) {
    if (cap === undefined) return <Stack top={<span className="tabular-nums">{num(used)}</span>} bottom="بدون سقف" />;
    return (
        <span className="flex min-w-0 flex-col gap-1">
            <span className="truncate text-foreground text-ui tabular-nums">
                {num(used)} از {num(cap)}
                {note !== undefined && <bdi className="text-meta text-muted-foreground"> · {note}</bdi>}
            </span>
            <span className="h-1 w-full max-w-24 overflow-hidden rounded-full bg-muted">
                <span
                    className={`block h-full rounded-full ${tone}`}
                    style={{ width: `${Math.min(100, (used / cap) * 100)}%` }}
                />
            </span>
        </span>
    );
}

/** The 20px switch, on or off. */
export const Switch = ({ on = true }: { on?: boolean }) => (
    <span
        className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 ${on ? "justify-end bg-primary" : "justify-start bg-control"}`}
    >
        <span className="size-4 rounded-full bg-card shadow-xs" />
    </span>
);

/** Hover-revealed row icons (edit, delete), as the workbench and lite tables draw them. */
export const RowIcons = ({ icons = ["pencil", "trash"] }: { icons?: readonly PageGlyph[] }) => (
    <span className="inline-flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/row:opacity-100">
        {icons.map((glyph) => (
            <Btn
                key={glyph}
                variant="ghost"
                size="icon-xs"
                icon={glyph}
                className={glyph === "trash" ? "text-danger" : "text-muted-foreground"}
            />
        ))}
    </span>
);

/** The drag grip of a sortable row (`SortableHandle`). */
export const Grip = () => (
    <span className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground">
        <Icon name="gripVertical" className="size-4" />
    </span>
);

/* ----------------------------------------------------------------------------------------------- */
/*  Cards                                                                                            */
/* ----------------------------------------------------------------------------------------------- */

export const CARD = "flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground";

/** A panel-kit Card with its title, optional description and action. */
export function Card({
    title,
    description,
    action,
    className = "",
    children,
}: {
    title?: ReactNode;
    description?: ReactNode;
    action?: ReactNode;
    className?: string;
    children: ReactNode;
}) {
    return (
        <div className={`${CARD} ${className}`}>
            {title !== undefined && (
                <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <span className="font-semibold text-body">{title}</span>
                        {description !== undefined && <span className="text-meta text-muted-foreground">{description}</span>}
                    </div>
                    {action}
                </div>
            )}
            {children}
        </div>
    );
}

/** `components/StatCard.tsx` with comparison off: label, chip, figure, the reserved delta row. */
export function StatCard({ label, icon, value, unit }: { label: string; icon: PageGlyph; value: string; unit?: string }) {
    return (
        <div className="flex flex-col gap-1 overflow-hidden rounded-lg border border-border bg-card p-4 transition-colors duration-150 hover:border-input hover:duration-0">
            <div className="flex min-w-0 items-start justify-between gap-2">
                <span className="truncate pt-0.5 font-medium text-meta text-muted-foreground">{label}</span>
                <span className="-mb-2 grid size-7 shrink-0 place-items-center rounded-md bg-inset">
                    <Icon name={icon} className="size-4 text-faint" />
                </span>
            </div>
            <span className="text-pretty break-words font-semibold text-foreground-heading text-kpi tabular-nums">
                {value}
                {unit !== undefined && (
                    <span className="ms-1 whitespace-nowrap font-medium text-meta text-muted-foreground">{unit}</span>
                )}
            </span>
            <span className="invisible text-meta">&nbsp;</span>
        </div>
    );
}

/** `SegmentedControl` size sm; the first item checked unless `active` says otherwise. */
export function Segmented({ items, active = 0 }: { items: readonly ReactNode[]; active?: number }) {
    return (
        <span className="inline-flex h-7 w-fit items-center gap-0.5 rounded-md border border-border-subtle bg-muted p-0.5">
            {items.map((item, index) => (
                <span
                    key={index}
                    className={`inline-flex h-full items-center justify-center rounded-[5px] px-2.5 font-medium text-ui ${
                        index === active ? "border border-border bg-card text-foreground shadow-xs" : "text-muted-foreground"
                    }`}
                >
                    {item}
                </span>
            ))}
        </span>
    );
}

/** `SettingRow`: the switch at the inline start, the label over its hint. */
export const SettingRow = ({ label, hint, on = true }: { label: string; hint: string; on?: boolean }) => (
    <div className="flex py-3 first:pt-0 last:pb-0">
        <div className="flex max-w-[40rem] items-start gap-3">
            <div className="flex h-5 shrink-0 items-center">
                <Switch on={on} />
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium text-foreground text-ui">{label}</span>
                <span className="text-meta text-muted-foreground">{hint}</span>
            </div>
        </div>
    </div>
);

/** A filled field at rest: label over the input (or select) with its value. */
export function Field({
    label,
    value,
    select = false,
    ltr = false,
    placeholder = false,
    className = "",
}: {
    label: string;
    value: string;
    select?: boolean;
    ltr?: boolean;
    placeholder?: boolean;
    className?: string;
}) {
    return (
        <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
            <span className="text-foreground text-ui">{label}</span>
            <span className="flex h-8 min-w-0 items-center gap-2 rounded-md border border-input bg-field px-2.5 text-ui">
                <span
                    dir={ltr ? "ltr" : undefined}
                    className={`min-w-0 flex-1 truncate ${ltr ? "text-end" : ""} ${placeholder ? "text-faint" : "text-foreground"}`}
                >
                    {value}
                </span>
                {select && <Icon name="chevronDown" className="size-3.5 shrink-0 text-faint" />}
            </span>
        </div>
    );
}

/* ----------------------------------------------------------------------------------------------- */
/*  Workbench (categories, tags, brands, attributes)                                                */
/* ----------------------------------------------------------------------------------------------- */

/**
 * `_shared/workbench-layout.tsx`: the 360px inspector first (the inline start, so the right in RTL)
 * holding its idle card, and the list card beside it.
 */
export function Workbench({ idle, idleIcon, children }: { idle: string; idleIcon: PageGlyph; children: ReactNode }) {
    return (
        <div className="grid min-h-0 flex-1 grid-cols-[360px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-3">
            <div className="min-w-0 self-start">
                <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-lg border border-border bg-card px-6 py-10 text-center">
                    <Icon name={idleIcon} className="size-5 text-muted-foreground" />
                    <p className="max-w-64 text-muted-foreground text-ui">{idle}</p>
                </div>
            </div>
            <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card">
                {children}
            </div>
        </div>
    );
}

/** `WorkbenchListHeader`: the card tabs (optional), then the search row. */
export function WorkbenchHeader({ tabs, search, trailing }: { tabs?: readonly TabSpec[]; search: string; trailing?: ReactNode }) {
    return (
        <div className={`flex shrink-0 flex-col gap-2 border-border border-b px-3 pb-2 ${tabs === undefined ? "pt-2" : "pt-1"}`}>
            {tabs !== undefined && <CardTabs tabs={tabs} />}
            <div className="flex items-center justify-between gap-2">
                <Search placeholder={search} />
                {trailing}
            </div>
        </div>
    );
}

/** `WorkbenchFooterCount`. */
export const WorkbenchFooter = ({ children }: { children: ReactNode }) => (
    <p className="shrink-0 border-border border-t px-4 py-2 text-meta text-muted-foreground">{children}</p>
);
