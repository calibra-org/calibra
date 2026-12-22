import { Moon } from "lucide-react";
import type { Metadata } from "next";

import { raaytiIcons } from "#/brand/icons";

import fa from "../../../../messages/fa.json";
import { PlatformState } from "../platform-state";

export const metadata: Metadata = { title: fa.platform.unavailableTitle, icons: raaytiIcons };

/** The shop exists but is suspended or archived (the API answered 503). */
export default function ShopUnavailablePage() {
    return <PlatformState state="unavailable" icon={<Moon aria-hidden="true" className="size-9" />} />;
}
