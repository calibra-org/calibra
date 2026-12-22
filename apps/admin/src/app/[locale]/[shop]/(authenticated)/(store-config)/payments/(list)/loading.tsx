import { ScreenLoading } from "#/components/screen-loading";

import { PaymentsScreen } from "./screen";

/** Shown on the click: the page itself, until the server's copy takes its place. */
export default function Loading() {
    return (
        <ScreenLoading>
            <PaymentsScreen />
        </ScreenLoading>
    );
}
