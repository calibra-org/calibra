import { Signpost } from "lucide-react";
import type { Metadata } from "next";

import { raaytiIcons } from "#/brand/icons";

import fa from "../../../../messages/fa.json";
import { PlatformState } from "../platform-state";

export const metadata: Metadata = { title: fa.platform.misroutedTitle, icons: raaytiIcons };

/** The shop renders with a different template than this deployment serves. */
export default function ShopMisroutedPage() {
    return <PlatformState state="misrouted" icon={<Signpost aria-hidden="true" className="size-9" />} />;
}
