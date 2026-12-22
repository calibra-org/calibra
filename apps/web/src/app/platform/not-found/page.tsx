import { Store } from "lucide-react";
import type { Metadata } from "next";

import { raaytiIcons } from "#/brand/icons";

import { PlatformState } from "../platform-state";

export const metadata: Metadata = { icons: raaytiIcons };

/** No shop at this host (unknown subdomain/domain, the bare apex, or an infra host). */
export default function ShopNotFoundPage() {
    return <PlatformState state="notFound" icon={<Store aria-hidden="true" className="size-9" />} />;
}
