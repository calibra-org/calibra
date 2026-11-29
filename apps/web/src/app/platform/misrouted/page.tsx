import { Signpost } from "lucide-react";

import { PlatformState } from "../platform-state";

/** The shop renders with a different template than this deployment serves. */
export default function ShopMisroutedPage() {
    return <PlatformState state="misrouted" icon={<Signpost aria-hidden="true" className="size-9" />} />;
}
