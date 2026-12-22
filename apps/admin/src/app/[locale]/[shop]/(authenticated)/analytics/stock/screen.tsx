import { StockView } from "#/views/analytics/stock/stock-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function AnalyticsStockScreen({ status }: { status?: string }) {
    return <StockView initialStatus={status} />;
}
