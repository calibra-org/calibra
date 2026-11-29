import { Moon } from "lucide-react";

import { PlatformState } from "../platform-state";

/** The shop exists but is suspended or archived (the API answered 503). */
export default function ShopUnavailablePage() {
    return <PlatformState state="unavailable" icon={<Moon aria-hidden="true" className="size-9" />} />;
}
