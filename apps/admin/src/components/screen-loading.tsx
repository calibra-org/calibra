import type { ReactNode } from "react";

/**
 * A page shown as its own `loading.tsx`. A list page asks the server for nothing but its frame, so
 * the placeholder can be the page itself: title, tabs, toolbar and table header are in their final
 * place from the click, and the table draws its own loading rows. It takes no input: the server's copy
 * replaces it a moment later, and a word typed into this one would be lost.
 */
export function ScreenLoading({ children }: { children: ReactNode }) {
    return (
        <div inert className="contents">
            {children}
        </div>
    );
}
