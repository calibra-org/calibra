"use client";

import { useEffect } from "react";

import { clearQueryStores } from "#/lib/queries/clear-stores";

/** Mounted by the login page after a sign-out: drops the signed-out account's cached shop data. */
export function SignedOutCleanup(): null {
    useEffect(() => {
        void clearQueryStores();
    }, []);
    return null;
}
