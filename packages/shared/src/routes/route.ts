import type { SheetStackEntry } from "./sheets";
import { serializeTableViewQuery } from "./table-view/serialize";
import { EMPTY_TABLE_VIEW_QUERY, type TableViewFilter, type TableViewSort } from "./table-view/types";

/**
 * The route primitive: one page, declared once by its path template, its parameters read off that
 * template at the type level.
 *
 * A template spells its dynamic segments with a colon (`/products/:id/edit`); the name is the Next
 * app-directory folder's (`[id]`), so a route table can be checked against the app tree it serves.
 * A link that omits `id`, or passes a parameter the template does not have, does not compile.
 *
 * Pure and framework-free: no React, no Next. Each app keeps its own table (`src/lib/routes.ts`)
 * and hands the generated path to its locale-aware `Link` / `router` / `redirect`.
 */

/** The value a path parameter takes. */
export type ParamValue = string | number;

type Simplify<T> = { [K in keyof T]: T[K] };

/** The parameter names a template declares, as a union of string literals (`never` for none). */
export type ParamNames<T extends string> = T extends `${string}:${infer Param}/${infer Rest}`
    ? Param | ParamNames<`/${Rest}`>
    : T extends `${string}:${infer Param}`
      ? Param
      : never;

/** The parameters a template takes: exactly its `:name` segments, each required. */
export type RouteParams<T extends string> = Simplify<{ [K in ParamNames<T>]: ParamValue }>;

/** The parameters {@link Route.match} reads back: each one decoded, always a string. */
export type MatchedParams<T extends string> = Simplify<{ [K in ParamNames<T>]: string }>;

/** One query value. Arrays join with commas; `undefined`, `null` and `""` drop the key. */
export type QueryValue = string | number | boolean | null | undefined | ReadonlyArray<string | number>;

/**
 * A plain query: a record (in insertion order) or a ready `URLSearchParams` (repeated keys kept).
 * The `sheets` key takes a stack ({@link SheetStackEntry}[]) and is written readable (`~`, `:`, `,` raw).
 */
export type QuerySearch =
    | URLSearchParams
    | (Readonly<Record<string, QueryValue | readonly SheetStackEntry[]>> & { sheets?: readonly SheetStackEntry[] });

/**
 * A list page's query in the TableView wire grammar (`filter[]=field:op:value`, `filterOr[]`,
 * `sort[]`, `page`, `limit`), plus the list's own declared params (`extras`) and an optional sheet
 * stack. Serialised by the same codec the list's `useTableView` reads with, so a link round-trips.
 */
export interface TableSearch {
    filter?: readonly TableViewFilter[];
    filterOr?: readonly TableViewFilter[];
    sort?: readonly TableViewSort[];
    page?: number;
    limit?: number;
    /** A list's declared top-level params (`?category=12`, `?q=`); arrays join with commas. */
    extras?: Readonly<Record<string, QueryValue>>;
    /** Sheets stacked over the list (`?sheets=taxonomy.detail~category:3`). */
    sheets?: readonly SheetStackEntry[];
}

/** Which search grammar a route speaks. */
export type SearchKind = "query" | "table";

/** The search argument a route of `K` takes. */
export type SearchOf<K extends SearchKind> = K extends "table" ? TableSearch : QuerySearch;

/** What {@link Route.generate} takes: no params for a static template, exactly its params otherwise. */
export type RouteArgs<T extends string, K extends SearchKind> = [ParamNames<T>] extends [never]
    ? [params?: Readonly<Record<string, never>>, search?: SearchOf<K>]
    : [params: RouteParams<T>, search?: SearchOf<K>];

/** How {@link Route.matches} compares a pathname: this page only, or this page and everything below it. */
export type MatchStrategy = "exact" | "startsWith";

/** Options a route (or a whole table, through a factory) is declared with. */
export interface RouteOptions {
    /**
     * Encodes one parameter value into one path segment. Defaults to `encodeURIComponent`. The
     * storefront passes `pathSegment` (Persian letters stay UTF-8). Whatever it returns must not
     * contain `/`, `?` or `#`; the route refuses a value that would.
     */
    encode?: (value: string) => string;
}

interface Segment {
    value: string;
    param: boolean;
}

function parse(template: string): Segment[] {
    if (template === "/") return [];
    return template
        .slice(1)
        .split("/")
        .map((segment) =>
            segment.startsWith(":") ? { value: segment.slice(1), param: true } : { value: segment, param: false },
        );
}

function checkTemplate(template: string, segments: readonly Segment[]): void {
    const names = segments.filter((segment) => segment.param).map((segment) => segment.value);
    let problem: string | null = null;
    if (!template.startsWith("/")) problem = 'starts with "/"';
    else if (template.length > 1 && template.endsWith("/")) problem = 'has no trailing "/"';
    else if (/[?#]/.test(template)) problem = "carries no query or hash";
    else if (names.some((name) => name === "")) problem = "names every parameter";
    else if (new Set(names).size !== names.length) problem = "names each parameter once";
    if (problem !== null) throw new Error(`A route template ${problem}: ${template}`);
}

function splitPath(pathname: string): string[] {
    const path = pathname.split(/[?#]/, 1)[0] ?? "";
    if (path === "/" || path === "") return [];
    return path.replace(/\/+$/, "").slice(1).split("/");
}

/**
 * The readable form of a `sheets` value (`serializeSheetStack`'s grammar, inlined so a link does not
 * pull in the stack codec): the codec's own separators stay raw in the address bar.
 */
function encodeSheets(stack: readonly SheetStackEntry[]): string {
    return encodeURIComponent(stack.map((entry) => `${entry.sheet}~${entry.entity}`).join(","))
        .replace(/%3A/gi, ":")
        .replace(/%2C/gi, ",");
}

function queryValue(value: QueryValue): string | null {
    if (value === undefined || value === null) return null;
    const serialized = Array.isArray(value) ? value.join(",") : String(value);
    return serialized === "" ? null : serialized;
}

function isSheetStack(value: unknown): value is readonly SheetStackEntry[] {
    return Array.isArray(value) && value.length > 0 && typeof value[0] === "object" && value[0] !== null;
}

/** `?a=1&b=2` (with its leading `?`), or `""` when nothing is set. Sheets always go last. */
function joinQuery(params: URLSearchParams, sheets: readonly SheetStackEntry[] | undefined): string {
    const query = params.toString();
    const stack = sheets !== undefined && sheets.length > 0 ? `sheets=${encodeSheets(sheets)}` : "";
    const parts = [query, stack].filter((part) => part !== "");
    return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

/** The query string a plain search names, with its leading `?`, or `""`. */
export function querySearchString(search: QuerySearch | undefined): string {
    if (search === undefined) return "";
    const params = new URLSearchParams();
    if (search instanceof URLSearchParams) {
        for (const [key, value] of search) params.append(key, value);
        return joinQuery(params, undefined);
    }
    let sheets: readonly SheetStackEntry[] | undefined;
    for (const [key, value] of Object.entries(search)) {
        if (key === "sheets" && isSheetStack(value)) {
            sheets = value;
            continue;
        }
        const serialized = queryValue(value as QueryValue);
        if (serialized !== null) params.set(key, serialized);
    }
    return joinQuery(params, sheets);
}

/** The query string a list search names (TableView grammar, then extras, then sheets), or `""`. */
export function tableSearchString(search: TableSearch | undefined): string {
    if (search === undefined) return "";
    const params = new URLSearchParams();
    const query = {
        ...EMPTY_TABLE_VIEW_QUERY,
        page: search.page ?? EMPTY_TABLE_VIEW_QUERY.page,
        limit: search.limit ?? EMPTY_TABLE_VIEW_QUERY.limit,
        filter: [...(search.filter ?? [])],
        filterOr: [...(search.filterOr ?? [])],
        sort: [...(search.sort ?? [])],
    };
    for (const [key, value] of serializeTableViewQuery(query)) params.append(key, value);
    for (const [key, value] of Object.entries(search.extras ?? {})) {
        const serialized = queryValue(value);
        if (serialized !== null) params.set(key, serialized);
    }
    return joinQuery(params, search.sheets);
}

/** A query-only href (`?sheets=…`) that stacks sheets over whatever page is open. */
export function sheetsHref(stack: readonly SheetStackEntry[]): string {
    return joinQuery(new URLSearchParams(), stack);
}

/** One declared page. Build one with {@link defineRoute} or {@link defineListRoute}. */
export class Route<T extends string, K extends SearchKind = "query"> {
    readonly #segments: readonly Segment[];
    readonly #encode: (value: string) => string;
    /** The path template, `:name` marking each parameter. */
    readonly template: T;
    /** The search grammar this page reads. */
    readonly searchKind: K;

    /** Plain fields, no parameter properties: the storefront's tests run this file under Node's type stripping. */
    constructor(template: T, searchKind: K, options: RouteOptions = {}) {
        this.template = template;
        this.searchKind = searchKind;
        this.#segments = parse(template);
        /** Template checks run in development and tests only: the types and the route-tree tests already hold them. */
        if (process.env.NODE_ENV !== "production") checkTemplate(template, this.#segments);
        this.#encode = options.encode ?? encodeURIComponent;
    }

    /** The parameter names, in template order. */
    get params(): readonly string[] {
        return this.#segments.filter((segment) => segment.param).map((segment) => segment.value);
    }

    /** The template in Next app-directory spelling (`/products/[id]`), for the route-tree tests. */
    get directory(): string {
        if (this.#segments.length === 0) return "/";
        return `/${this.#segments.map((segment) => (segment.param ? `[${segment.value}]` : segment.value)).join("/")}`;
    }

    #fill(params: Readonly<Record<string, ParamValue>> | undefined): string {
        const values = params ?? {};
        const path = this.#segments
            .map((segment) => {
                if (!segment.param) return segment.value;
                const raw = values[segment.value];
                if (raw === undefined || raw === null || String(raw) === "") {
                    throw new Error(`Route ${this.template} is missing its "${segment.value}"`);
                }
                const value = String(raw);
                const encoded = this.#encode(value);
                /** One segment, always: no `.` / `..` and nothing an encoder let through that would split it. */
                if (value === "." || value === ".." || /[/?#]/.test(encoded)) {
                    throw new Error(`Route ${this.template}: "${segment.value}" must encode into one segment`);
                }
                return encoded;
            })
            .join("/");
        return `/${path}`;
    }

    /**
     * The path (plus query) for `params`, locale-less: hand it to the app's locale-aware `Link`,
     * `router` or `redirect`. Throws on a missing or empty parameter (the types already refuse one;
     * the check is for callers that widened them away).
     */
    generate(...[params, search]: RouteArgs<T, K>): string {
        const query =
            this.searchKind === "table"
                ? tableSearchString(search as TableSearch | undefined)
                : querySearchString(search as QuerySearch | undefined);
        return `${this.#fill(params as Readonly<Record<string, ParamValue>> | undefined)}${query}`;
    }

    /**
     * The parameters `pathname` binds when it is this page, or `null`. A query or hash is ignored, a
     * trailing slash tolerated; values come back decoded. A literal segment beats nothing here: a
     * caller holding `/products/new` and `/products/:id` asks the literal one first.
     */
    match(pathname: string): MatchedParams<T> | null {
        const parts = splitPath(pathname);
        if (parts.length !== this.#segments.length) return null;
        const params: Record<string, string> = {};
        for (const [index, segment] of this.#segments.entries()) {
            const part = parts[index] ?? "";
            if (segment.param) {
                if (part === "") return null;
                try {
                    params[segment.value] = decodeURIComponent(part);
                } catch {
                    return null;
                }
            } else if (part !== segment.value) {
                return null;
            }
        }
        return params as MatchedParams<T>;
    }

    /**
     * The parameters `pathname` binds when it is this page or anything below it (`/tenants/3/x` is
     * under `/tenants/:id` with `{ id: "3" }`), else `null`. The root is only ever itself, and the
     * boundary is a whole segment, so `/products-x` is not under `/products`.
     */
    matchPrefix(pathname: string): MatchedParams<T> | null {
        if (this.#segments.length === 0) return this.match(pathname);
        const parts = splitPath(pathname);
        if (parts.length < this.#segments.length) return null;
        return this.match(`/${parts.slice(0, this.#segments.length).join("/")}`);
    }

    /** Whether `pathname` is this page (`exact`) or this page or anything below it (`startsWith`, see {@link matchPrefix}). */
    matches(pathname: string, strategy: MatchStrategy = "exact"): boolean {
        return (strategy === "exact" ? this.match(pathname) : this.matchPrefix(pathname)) !== null;
    }
}

/** A route, whatever its template and search kind. */
// oxlint-disable-next-line typescript/no-explicit-any -- the variance escape every heterogeneous route collection needs
export type AnyRoute = Route<any, SearchKind>;

/**
 * Declare a page at `template` whose query is a plain record.
 *
 * @example
 * const detail = defineRoute("/products/:id");
 * detail.generate({ id: 12 }); // "/products/12"
 * detail.generate({}); // type error: `id` is missing
 */
export function defineRoute<const T extends `/${string}`>(template: T, options?: RouteOptions): Route<T, "query"> {
    return new Route(template, "query", options);
}

/**
 * Declare a list page whose query is the TableView grammar.
 *
 * @example
 * const orders = defineListRoute("/orders");
 * orders.generate(undefined, { filter: [scopeFilter("customer_id", 7)] });
 * // "/orders?filter%5B%5D=customer_id%3Ain%3A7"
 */
export function defineListRoute<const T extends `/${string}`>(template: T, options?: RouteOptions): Route<T, "table"> {
    return new Route(template, "table", options);
}

/** A record scope: the list narrowed to the rows of one record (`product_id in [12]`). */
export function scopeFilter(field: string, id: number): TableViewFilter {
    return { field, op: "in", value: [id] };
}
