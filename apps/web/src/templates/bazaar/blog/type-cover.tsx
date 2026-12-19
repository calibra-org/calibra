import { cn } from "../lib/cn";

/** The first letter of a title (a whole grapheme, so a Persian letter with its mark stays one). */
function initialOf(title: string): string {
    const trimmed = title.trim();
    if (trimmed === "") return "";
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return segmenter.segment(trimmed)[Symbol.iterator]().next().value?.segment ?? "";
}

/**
 * The typographic cover of a post without a picture: the accent wash with the category as a kicker,
 * the title set large in the heading face and its first letter as a huge faint glyph at the bottom
 * end. Sized from its own box (`@container`, `cqi`), so it reads the same on a phone card and a
 * desktop lead. `initial` shows only the letter (the small square of a list row). Decorative: the
 * real title follows it, so the whole cover is hidden from assistive tech. Fill a positioned box.
 */
export function TypeCover({
    title,
    category,
    initial = false,
    className,
}: {
    title: string;
    category?: string | null;
    initial?: boolean;
    className?: string;
}) {
    const letter = initialOf(title);
    if (initial) {
        return (
            <span
                aria-hidden="true"
                className={cn(
                    "@container absolute inset-0 grid place-items-center overflow-hidden bg-accent-soft font-heading font-black text-accent-ink/70",
                    className,
                )}
            >
                <span className="text-[48cqi] leading-none">{letter}</span>
            </span>
        );
    }
    return (
        <span
            aria-hidden="true"
            className={cn("@container absolute inset-0 overflow-hidden bg-accent-soft text-accent-ink select-none", className)}
        >
            <span className="absolute -bottom-[14cqi] end-[4cqi] font-heading text-[60cqi] leading-none font-black text-accent-ink/10">
                {letter}
            </span>
            <span className="relative flex h-full flex-col gap-[3cqi] p-[7cqi]">
                {category ? <span className="text-meta font-bold">{category}</span> : null}
                <span className="line-clamp-3 max-w-[85%] font-heading text-[clamp(1.125rem,7cqi,2rem)] leading-[1.45] font-black text-balance">
                    {title}
                </span>
            </span>
        </span>
    );
}
