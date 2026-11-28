import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

/**
 * Quiet keyboard-shortcut hint inside a button or menu row (`I`, `P`, `S`). Inherits the button's
 * colour at reduced opacity so it reads on both solid and outline buttons; hidden below `md`, where
 * there is rarely a hardware keyboard.
 */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <kbd
            aria-hidden="true"
            className={cn(
                "ms-0.5 hidden min-w-4 rounded border border-current/25 px-1 text-center font-sans text-[10px] leading-4 opacity-70 md:inline-block",
                className,
            )}
        >
            {children}
        </kbd>
    );
}
