import { Signpost } from "lucide-react";
import type { Metadata } from "next";

import { raaytiIcons } from "#/brand/icons";

import { PlatformState } from "../platform-state";

export const metadata: Metadata = { icons: raaytiIcons };

/** The shop renders with a different template than this deployment serves. */
export default function ShopMisroutedPage() {
    return <PlatformState state="misrouted" icon={<Signpost aria-hidden="true" className="size-9" />} />;
}
