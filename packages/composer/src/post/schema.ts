import { EMBED_ID_PATTERNS, parseEmbedUrl } from "./embed";
import * as model from "./model";
import { postReadingMinutes } from "./text";

/**
 * The post schema as plain JSON: what the admin editor (which does not depend on this package)
 * mirrors by hand. The composer test writes it to `post-schema.fixture.json` next to this file and
 * fails when the committed copy drifts; the admin's parity test reads that committed file and fails
 * when its mirror drifts. Regenerate with `UPDATE_POST_SCHEMA=1 pnpm --filter @raayti/composer test`, then `pnpm format:fix`.
 */

/** Sample addresses the admin's embed parser must read the same way. */
export const EMBED_URL_SAMPLES: readonly string[] = [
    "https://www.aparat.com/v/AbC12",
    "aparat.com/v/xyz987",
    "https://www.aparat.com/video/video/embed/videohash/AbC12/vt/frame",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90",
    "https://youtu.be/dQw4w9WgXcQ?t=1m30s",
    "youtube.com/shorts/dQw4w9WgXcQ",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=short",
    "https://vimeo.com/123456",
    "javascript:alert(1)",
    "https://evil.example/v/AbC12",
];

/** Word counts the admin's reading-time copy must agree on. */
const READING_SAMPLES: readonly [number, string][] = [
    [0, "fa"],
    [1, "fa"],
    [200, "fa"],
    [201, "fa"],
    [1000, "fa"],
    [230, "en"],
    [231, "en"],
];

export function postSchema() {
    return {
        version: 1,
        nodes: model.POST_NODES,
        reservedNodes: model.RESERVED_POST_NODES,
        marks: model.POST_MARKS,
        topLevelBlocks: model.TOP_LEVEL_BLOCKS,
        children: model.POST_CHILDREN,
        enums: {
            textAligns: model.TEXT_ALIGNS,
            headingLevels: model.HEADING_LEVELS,
            calloutTones: model.CALLOUT_TONES,
            imageSizes: model.IMAGE_SIZES,
            imageAligns: model.IMAGE_ALIGNS,
            galleryLayouts: model.GALLERY_LAYOUTS,
            galleryColumns: model.GALLERY_COLUMNS,
            embedProviders: model.EMBED_PROVIDERS,
            buttonVariants: model.BUTTON_VARIANTS,
            buttonAligns: model.BUTTON_ALIGNS,
            productCardLayouts: model.PRODUCT_CARD_LAYOUTS,
            productGridSources: model.PRODUCT_GRID_SOURCES,
            productGridColumns: model.PRODUCT_GRID_COLUMNS,
            codeLanguages: model.CODE_LANGUAGES,
        },
        defaults: model.POST_DEFAULTS,
        limits: {
            docMaxBytes: model.POST_DOC_MAX_BYTES,
            maxBlocks: model.POST_MAX_BLOCKS,
            maxTextChars: model.POST_MAX_TEXT_CHARS,
            maxProductRefs: model.POST_MAX_PRODUCT_REFS,
            maxMediaRefs: model.POST_MAX_MEDIA_REFS,
            maxEmbeds: model.POST_MAX_EMBEDS,
            galleryMinItems: model.POST_GALLERY_MIN_ITEMS,
            galleryMaxItems: model.POST_MAX_GALLERY_ITEMS,
            gridMin: model.POST_GRID_MIN,
            gridMax: model.POST_GRID_MAX,
            tableMaxCols: model.POST_TABLE_MAX_COLS,
            tableMaxRows: model.POST_TABLE_MAX_ROWS,
            cellMaxSpan: model.POST_CELL_MAX_SPAN,
            listMaxDepth: model.POST_LIST_MAX_DEPTH,
            calloutMaxChildren: model.POST_CALLOUT_MAX_CHILDREN,
            codeMaxChars: model.POST_CODE_MAX_CHARS,
            orderedStartMax: model.POST_ORDERED_START_MAX,
            maxTocMarkers: model.POST_MAX_TOC_MARKERS,
        },
        textCaps: model.POST_TEXT_CAPS,
        readingWpm: model.READING_WPM,
        readingCases: READING_SAMPLES.map(([words, locale]) => ({ words, locale, minutes: postReadingMinutes(words, locale) })),
        embedIdPatterns: Object.fromEntries(
            Object.entries(EMBED_ID_PATTERNS).map(([provider, pattern]) => [provider, pattern.source]),
        ),
        embedCases: EMBED_URL_SAMPLES.map((url) => ({ url, expected: parseEmbedUrl(url) })),
    };
}
