import { ScreenLoading } from "#/components/screen-loading";

import { ProductsExportHistoryScreen } from "./screen";

/** Shown on the click: the page itself, until the server's copy takes its place. */
export default function Loading() {
    return (
        <ScreenLoading>
            <ProductsExportHistoryScreen />
        </ScreenLoading>
    );
}
