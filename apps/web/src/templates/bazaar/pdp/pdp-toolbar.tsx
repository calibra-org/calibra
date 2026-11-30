import type { CategoryNode } from "../lib/category-tree";
import { BackButton, CartLink } from "../shell/header-parts";
import { SearchOverlay } from "../shell/search";
import { ShellHide } from "../shell/shell-hide";

import { ShareButton } from "./share-button";

/**
 * The product page's own phone toolbar (the shell's mobile header and bottom nav step aside): back
 * at the start; search, cart and share at the end. Sticky, so search and the cart stay one tap away.
 */
export function PdpToolbar({ tree, name }: { tree: CategoryNode[]; name: string }) {
    return (
        <>
            <ShellHide parts={["mobile-header", "bottom-nav"]} />
            <div className="sticky top-0 z-header flex h-14 box-content items-center gap-1 border-b border-divider bg-surface px-2 pt-[env(safe-area-inset-top,0px)] lg:hidden">
                <BackButton />
                <div className="ms-auto flex items-center">
                    <SearchOverlay tree={tree} variant="icon" />
                    <CartLink />
                    <ShareButton name={name} size="lg" />
                </div>
            </div>
        </>
    );
}
