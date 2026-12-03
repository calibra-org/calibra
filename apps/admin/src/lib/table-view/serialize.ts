/** The TableView wire codec lives with the route core (`@raayti/shared/routes`), which serialises list links. */
export {
    applyTableViewPatch,
    EMPTY_TABLE_VIEW_QUERY,
    parseTableViewQuery,
    serializeTableViewQuery,
    TABLE_VIEW_DEFAULT_LIMIT,
    TABLE_VIEW_DEFAULT_PAGE,
    toUrlSearchParams,
} from "@raayti/shared/routes";
