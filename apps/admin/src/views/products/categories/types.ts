import type { AdminCategory } from "#/lib/types";

/**
 * Tree-aware projection of an {@link AdminCategory}. The data layer hands us a flat list keyed
 * by `parentId`; the view layer wants a depth-aware ordered list that the drag-and-drop tree
 * can render and reshape without an extra walk per render. {@link flattenCategoryTree} fills in
 * `depth`, `parentChain`, and `hasChildren` once per data change.
 */
export interface CategoryTreeRow {
    category: AdminCategory;
    depth: number;
    parentChain: number[];
    hasChildren: boolean;
    /**
     * Pre-computed descendant count (own children + grandchildren + …). Used in the inspector
     * preview and to decide whether a subtree can be safely deleted without orphaning rows.
     */
    descendantCount: number;
    /**
     * Sum of `productCount` over this row and every descendant. A product filed under several
     * descendants counts once per category, so this is an upper bound, labelled as such in the UI.
     * Optional because the picker rows built outside the tree never render the count pill.
     */
    subtreeProductCount?: number;
    /**
     * Visual flag — true when this row is currently expanded so its children render below it.
     * The expand/collapse state lives in the view, not in the data, so a refetch never wipes it.
     */
    isExpanded: boolean;
}

/**
 * Pending drop projection emitted by the drag controller. The renderer reads this to (a) draw
 * the projected indent on the active row, (b) flag the projected parent for the "drop as child"
 * halo, and (c) surface the live caption near the cursor.
 */
export interface DropProjection {
    /** Target parent id after drop, or `null` for top-level placement. */
    parentId: number | null;
    /** 0-based depth the row will live at after the drop. Capped by {@link MAX_TREE_DEPTH}. */
    depth: number;
    /**
     * What the drop will do — derived from the cursor's vertical position inside the target row:
     *
     *   - `above`  — top quarter: insert as the target's previous sibling.
     *   - `below`  — bottom quarter: insert as the target's next sibling.
     *   - `inside` — middle half: nest as the last child of the target row.
     *
     * The Y-zone model trades the previous horizontal-offset-to-nest gesture for one that
     * matches every desktop file manager, which is what operators actually expect from a tree.
     */
    kind: "above" | "below" | "inside";
    /** The row id the cursor is hovering over — the anchor for the visual indicator. */
    targetId: number;
}

/** Hard ceiling on visible nesting. Past this point the tree gets unreadable; keep it sensible. */
export const MAX_TREE_DEPTH = 5;

/** Pixels of horizontal indent applied per depth level. */
export const TREE_INDENT_PX = 22;

/**
 * Share of the hovered row's width the cursor must travel horizontally (in the deeper-indent
 * direction) before the drop projection flips from "reorder" to "nest". A larger ratio gives
 * a larger vertical-only "safe zone" — the user can drift sideways while reordering without
 * accidentally nesting. 0.33 keeps a generous two-thirds of the row's width as the nest
 * trigger but still requires a clearly intentional sideways gesture (≈ 200 px on a 600 px
 * row, well past the noise floor of incidental cursor motion).
 */
export const NEST_HORIZONTAL_RATIO = 0.33;
