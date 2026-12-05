/**
 * The text link's look (§3.3c), apart from `cn` so a client island (the lead form's privacy link)
 * can use it without shipping `tailwind-merge`: `--link` (violet-11), deepening to violet-12 with a
 * 1.5px underline 4px below the baseline on hover. Layout (inline-flex, the arrow gap) stays with
 * the caller; `TextLink` adds it.
 */
export const TEXT_LINK_CLASSES = [
    "rounded-sm font-medium text-link mk-focus-ring",
    "decoration-[1.5px] underline-offset-4 transition-colors duration-(--mk-hover-out) ease-mk-hover",
    "mk-hover:text-link-hover mk-hover:underline mk-hover:duration-(--mk-hover-in) motion-reduce:transition-none",
].join(" ");
