import type { ReactNode } from "react";

import { ShellHide } from "../shell/shell-hide";
import { Container } from "../ui/layout";

import { AccountNavList } from "./nav";
import { AccountIdentity } from "./parts";

export interface AccountIdentityData {
    firstName: string;
    lastName: string;
    phone: string | null;
}

/**
 * The account area's frame. Desktop: a sticky sidebar card (identity with the edit pencil above the
 * section list and sign out) beside the page. Phones: no sidebar — the overview *is* the menu, and
 * every page renders its own toolbar (`AccountPage`), so the shop's mobile header steps aside.
 * Nothing here prints (the invoice prints on its own).
 */
export function AccountShell({ identity, children }: { identity: AccountIdentityData; children: ReactNode }) {
    return (
        <>
            <ShellHide parts={["mobile-header", "mobile-footer"]} />
            <Container className="max-lg:px-0 lg:py-6">
                <div className="grid lg:grid-cols-[17.5rem_minmax(0,1fr)] lg:items-start lg:gap-6">
                    <aside
                        className="hidden lg:sticky lg:top-[calc(var(--sticky-top)+1.5rem)] lg:block print:hidden"
                        data-account-aside
                    >
                        <div className="overflow-hidden rounded-tile border border-divider bg-surface">
                            <AccountIdentity {...identity} className="border-b border-divider p-4" />
                            <AccountNavList className="py-2" />
                        </div>
                    </aside>
                    <div className="min-w-0 pb-6">{children}</div>
                </div>
            </Container>
        </>
    );
}
