/**
 * The magazine index's editorial rules (bazaar `/blog`, page 1): which post leads, which posts sit
 * beside it, which categories get a shelf and which posts fill each shelf. Pure and generic over the
 * card shape, so the route can decide what to fetch and the view stays a plain composition.
 */

/** The least a rule needs from a post card. */
export interface MagazinePost {
    id: number;
    pinned: boolean;
}

/** The least a rule needs from a category node of the public tree. */
export interface MagazineCategory {
    id: number;
    slug: string;
    name: string;
    post_count: number;
}

/** Posts listed beside the lead story («تازه‌ها»). */
export const LEAD_ASIDE_POSTS = 4;
/** Below this many posts on the page there is no «تازه‌ها» column and no shelves: the lead and a grid. */
export const MAGAZINE_MIN_POSTS = 6;
/** At most this many category shelves on the first page. */
export const MAX_SHELVES = 3;
/** Cards per shelf; a shelf that cannot fill it is skipped. */
export const SHELF_SIZE = 3;

/** A category whose slug or name says it holds buying guides: it gets the first shelf. */
const BUYING_GUIDE = /buying-guide|راهنمای\s*خرید/i;

/** The lead story: the first pinned post (`pinned` is the newest pinned first), otherwise the newest post. */
export function leadPost<T extends MagazinePost>(posts: readonly T[], pinned: readonly T[]): T | null {
    return pinned[0] ?? posts.find((post) => post.pinned) ?? posts[0] ?? null;
}

/**
 * How the first page splits: the lead, the posts listed beside it and the rest (the chronological
 * grid). A page with fewer than {@link MAGAZINE_MIN_POSTS} posts gets no side list (`aside` empty):
 * the lead and a grid of the others.
 */
export function leadRow<T extends MagazinePost>(
    posts: readonly T[],
    lead: T | null,
): { lead: T | null; aside: T[]; rest: T[]; shelves: boolean } {
    if (!lead) return { lead: null, aside: [], rest: [...posts], shelves: false };
    const others = posts.filter((post) => post.id !== lead.id);
    const full = posts.length >= MAGAZINE_MIN_POSTS;
    const aside = full ? others.slice(0, LEAD_ASIDE_POSTS) : [];
    const rest = others.slice(aside.length);
    return { lead, aside, rest, shelves: full };
}

/**
 * The categories that get a shelf: top-level ones with at least {@link SHELF_SIZE} live posts, the
 * most posts first (a buying-guide category always first), at most {@link MAX_SHELVES}. Fetch a
 * little more than you show: a shelf whose posts all sit in the lead row is skipped later.
 */
export function shelfCategories<T extends MagazineCategory>(tree: readonly T[], max = MAX_SHELVES): T[] {
    const guide = (category: T) => (BUYING_GUIDE.test(category.slug) || BUYING_GUIDE.test(category.name) ? 1 : 0);
    return tree
        .filter((category) => category.post_count >= SHELF_SIZE)
        .toSorted((a, b) => guide(b) - guide(a) || b.post_count - a.post_count)
        .slice(0, max);
}

/** A shelf's cards: the category's newest posts not already in the lead row, or `null` when fewer than {@link SHELF_SIZE} remain. */
export function shelfPosts<T extends MagazinePost>(posts: readonly T[], shown: ReadonlySet<number>): T[] | null {
    const fresh = posts.filter((post) => !shown.has(post.id)).slice(0, SHELF_SIZE);
    return fresh.length === SHELF_SIZE ? fresh : null;
}

/**
 * The first page's shelves, with no post shown twice and «تازه‌ترین‌ها» kept whole and in order (the
 * reader expects chronology there): a shelf takes its category's newest posts that the page does
 * not already show (the lead row, the grid and every earlier shelf), so shelves surface the older
 * stories a reader would otherwise only reach through the pager. A shelf that cannot fill
 * {@link SHELF_SIZE} is skipped, so a young blog whose posts all fit on page 1 has no shelves. `lists`
 * pairs with `categories` by position (`null` for a list that failed).
 */
export function arrangeShelves<C, T extends MagazinePost>(input: {
    categories: readonly C[];
    lists: ReadonlyArray<readonly T[] | null>;
    /** The posts the lead row shows. */
    shown: ReadonlySet<number>;
    /** The page's posts after the lead row, newest first. */
    rest: readonly T[];
}): { shelves: Array<{ category: C; posts: T[] }>; rest: T[] } {
    const taken = new Set([...input.shown, ...input.rest.map((post) => post.id)]);
    const shelves: Array<{ category: C; posts: T[] }> = [];
    input.categories.forEach((category, index) => {
        const posts = shelfPosts(input.lists[index] ?? [], taken);
        if (!posts) return;
        for (const post of posts) taken.add(post.id);
        shelves.push({ category, posts });
    });
    return { shelves, rest: [...input.rest] };
}
