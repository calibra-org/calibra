/** What a report widget needs to render its failed-load state. */
export interface ReportErrorProps {
    /** The query failed and there is no data to show, so the widget must not fall back to zeros. */
    isError?: boolean;
    onRetry?: () => void;
    /** A retry is in flight (the query stays `error` until it succeeds). */
    isRetrying?: boolean;
}

interface QueryLike {
    isError: boolean;
    data: unknown;
    isFetching: boolean;
    refetch: () => Promise<unknown>;
}

/**
 * Map a TanStack query onto {@link ReportErrorProps}. A failed background refetch over data that
 * already loaded keeps showing that data; only a load with nothing to show becomes an error state.
 */
export function reportQueryError(query: QueryLike): ReportErrorProps {
    return {
        isError: query.isError && query.data === undefined,
        onRetry: () => void query.refetch(),
        isRetrying: query.isFetching,
    };
}
