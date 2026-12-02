"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { usePathname } from "#/lib/i18n/navigation";

import { activeGroupId, type NavGroupId } from "./nav-config";
import {
    enterGroup,
    isGroupOpen,
    NAV_STATE_COOKIE,
    type NavOverrides,
    navStorageKey,
    parseNavStorage,
    serializeNavCookie,
    serializeNavStorage,
    toggleSaved,
} from "./nav-state";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

interface NavCollapseValue {
    isOpen: (id: NavGroupId) => boolean;
    setOpen: (id: NavGroupId, open: boolean) => void;
}

const NavCollapseContext = createContext<NavCollapseValue | null>(null);

function persist(userId: number | string, closed: readonly NavGroupId[]): void {
    try {
        window.localStorage.setItem(navStorageKey(userId), serializeNavStorage(closed));
    } catch {
        /** Storage blocked (private mode): the cookie still carries the choice. */
    }
    try {
        // oxlint-disable-next-line unicorn/no-document-cookie -- the layout reads it during SSR so the first paint matches; a cookie is the only option
        document.cookie = `${NAV_STATE_COOKIE}=${serializeNavCookie(userId, closed)};path=/;max-age=${ONE_YEAR_SECONDS};SameSite=Lax`;
    } catch {
        /** Cookies blocked: the state lasts for this visit only. */
    }
}

/**
 * Holds the sidebar's group open states for the desktop rail and the mobile drawer alike (spec
 * §6.11.3). The server passes the closed set it read from the cookie, so the first paint matches and
 * nothing jumps after hydration. Only the user's explicit toggles are saved, per user, in localStorage
 * and the cookie mirror; the route auto-opening a group is a per-visit override.
 */
export function NavCollapseProvider({
    userId,
    initialClosed,
    children,
}: {
    userId: number | string;
    /** The closed set from the cookie, or `null` when there was none for this user. */
    initialClosed: readonly NavGroupId[] | null;
    children: ReactNode;
}) {
    const pathname = usePathname();
    const activeGroup = activeGroupId(pathname);
    const [savedClosed, setSavedClosed] = useState<readonly NavGroupId[]>(initialClosed ?? []);
    const [overrides, setOverrides] = useState<NavOverrides>(() => enterGroup({}, undefined, activeGroup));
    const [lastActiveGroup, setLastActiveGroup] = useState(activeGroup);

    /** Entering a group (a link, the palette, the back button) opens it for the visit; leaving never closes it. */
    if (activeGroup !== lastActiveGroup) {
        setLastActiveGroup(activeGroup);
        const next = enterGroup(overrides, lastActiveGroup, activeGroup);
        if (next !== overrides) setOverrides(next);
    }

    /**
     * Without a cookie (cleared, or first visit on this browser) adopt this user's localStorage
     * entry and re-mirror it, so the next server render matches.
     */
    useEffect(() => {
        if (initialClosed !== null) return;
        let stored: NavGroupId[] | null = null;
        try {
            stored = parseNavStorage(window.localStorage.getItem(navStorageKey(userId)));
        } catch {
            stored = null;
        }
        if (stored === null) return;
        // oxlint-disable-next-line react/set-state-in-effect -- localStorage is only readable after hydration; reading it during render would mismatch the server paint
        setSavedClosed(stored);
        persist(userId, stored);
    }, [initialClosed, userId]);

    const setOpen = useCallback(
        (id: NavGroupId, open: boolean) => {
            setOverrides((current) => ({ ...current, [id]: open }));
            setSavedClosed((current) => {
                const next = toggleSaved(current, id, open);
                persist(userId, next);
                return next;
            });
        },
        [userId],
    );

    const value = useMemo<NavCollapseValue>(
        () => ({ isOpen: (id) => isGroupOpen(id, { overrides, savedClosed, activeGroup }), setOpen }),
        [overrides, savedClosed, activeGroup, setOpen],
    );

    return <NavCollapseContext.Provider value={value}>{children}</NavCollapseContext.Provider>;
}

/** The shared group state. Outside the provider (a test, a story) every group is open and toggles locally. */
export function useNavCollapse(): NavCollapseValue {
    const context = useContext(NavCollapseContext);
    const [local, setLocal] = useState<NavOverrides>({});
    const fallback = useMemo<NavCollapseValue>(
        () => ({
            isOpen: (id) => local[id] ?? true,
            setOpen: (id, open) => setLocal((current) => ({ ...current, [id]: open })),
        }),
        [local],
    );
    return context ?? fallback;
}
