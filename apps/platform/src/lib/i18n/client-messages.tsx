import { pickMessages, type MessageTree } from "@raayti/shared";
import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";

import { MergeMessages } from "./merge-messages";

/**
 * Ships `namespaces` to the client components below it, on top of what the providers above already
 * shipped (`CONSOLE_ROOT_MESSAGES`, `CONSOLE_SHELL_MESSAGES`): a page sends only what it adds,
 * once, in its own RSC payload. Server component; used by pages and section layouts.
 */
export async function ClientMessages({ namespaces, children }: { namespaces: readonly string[]; children: ReactNode }) {
    const messages = (await getMessages()) as MessageTree;
    return <MergeMessages messages={pickMessages(messages, namespaces)}>{children}</MergeMessages>;
}
