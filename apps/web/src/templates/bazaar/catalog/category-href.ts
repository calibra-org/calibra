/** The listing URL for a category with a preset (a rail's "see all"); `page=1` forces the listing over the landing. */
export function categoryListingHref(pathname: string, preset: Record<string, string> = {}): string {
    const query = new URLSearchParams(Object.keys(preset).length > 0 ? preset : { page: "1" });
    return `${pathname}?${query.toString()}`;
}
