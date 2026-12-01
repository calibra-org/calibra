import { AccountSkeleton } from "#/templates/bazaar/account/skeleton";

/** Account pages load inside the account shell: the sidebar stays, the content shows its skeleton. */
export default function AccountLoading() {
    return <AccountSkeleton />;
}
