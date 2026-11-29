import { Store } from "lucide-react";

import { PlatformState } from "../platform-state";

/** No shop at this host (unknown subdomain/domain, the bare apex, or an infra host). */
export default function ShopNotFoundPage() {
    return <PlatformState state="notFound" icon={<Store aria-hidden="true" className="size-9" />} />;
}
