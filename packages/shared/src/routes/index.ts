/**
 * `@raayti/shared/routes`: the framework-free route core every frontend declares its pages with.
 * Each app keeps ONE table (`src/lib/routes.ts`) built from {@link defineRoute} /
 * {@link defineListRoute}; components link by naming an entry (`routes.coupons.detail.generate({ id })`),
 * never by spelling a path. See `README.md` next to this file.
 */

export {
    type AnyRoute,
    defineListRoute,
    defineRoute,
    type MatchedParams,
    type MatchStrategy,
    type ParamNames,
    type ParamValue,
    type QuerySearch,
    type QueryValue,
    querySearchString,
    Route,
    type RouteArgs,
    type RouteOptions,
    type RouteParams,
    scopeFilter,
    type SearchKind,
    type SearchOf,
    sheetsHref,
    type TableSearch,
    tableSearchString,
} from "./route";
export { createShopRoutes, type ShopRoutes } from "./storefront";
export { findRoute, flattenRoutes } from "./table";
export { absoluteHref, externalHref } from "./external";
export {
    closeSheetLayer,
    NEW_ENTITY,
    openSheetLayer,
    parseSheetStack,
    popSheetLayer,
    pushSheetLayer,
    replaceSheetLayer,
    type SheetStackEntry,
    serializeSheetStack,
    sheetStackEquals,
    withSheetStack,
} from "./sheets";
export {
    TABLE_VIEW_OPERATORS,
    TABLE_VIEW_SORT_DIRS,
    type TableViewOperator,
    type TableViewSortDir,
    VOID_OPERATORS,
} from "./table-view/constants";
export {
    applyTableViewPatch,
    EMPTY_TABLE_VIEW_QUERY,
    parseTableViewQuery,
    serializeTableViewQuery,
    TABLE_VIEW_DEFAULT_LIMIT,
    TABLE_VIEW_DEFAULT_PAGE,
    toUrlSearchParams,
} from "./table-view/serialize";
export type { TableViewFilter, TableViewPrimitive, TableViewQuery, TableViewSort } from "./table-view/types";
