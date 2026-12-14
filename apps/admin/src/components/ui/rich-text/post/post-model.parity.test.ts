import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import * as model from "./post-model";

/**
 * The admin mirrors `@raayti/composer/post` by hand (it does not depend on the package). The
 * composer's `schema.test.ts` writes the schema to the committed `post-schema.fixture.json` and fails
 * when it drifts there; this test reads that same committed file and fails when the admin's copy
 * drifts here. Fix a failure by updating `post-model.ts`, never the fixture.
 */
const FIXTURE = join(__dirname, "../../../../../../../packages/composer/src/post/post-schema.fixture.json");

interface Fixture {
    version: number;
    nodes: string[];
    reservedNodes: string[];
    marks: string[];
    topLevelBlocks: string[];
    children: Record<string, string[]>;
    enums: Record<string, (string | number)[]>;
    defaults: Record<string, string | number>;
    limits: Record<string, number>;
    textCaps: Record<string, number>;
    readingWpm: Record<string, number>;
    readingCases: { words: number; locale: string; minutes: number }[];
}

const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture;

describe("post-model parity with post-schema.fixture.json", () => {
    it("reads schema version 1", () => {
        expect(fixture.version).toBe(1);
    });

    it("has the same nodes, reserved nodes, marks and top-level blocks", () => {
        expect(model.POST_NODES).toEqual(fixture.nodes);
        expect(model.RESERVED_POST_NODES).toEqual(fixture.reservedNodes);
        expect(model.POST_MARKS).toEqual(fixture.marks);
        expect(model.TOP_LEVEL_BLOCKS).toEqual(fixture.topLevelBlocks);
    });

    it("has the same content rules", () => {
        expect(model.POST_CHILDREN).toEqual(fixture.children);
    });

    it("has the same enums", () => {
        expect({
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
        }).toEqual(fixture.enums);
    });

    it("has the same defaults, limits and text caps", () => {
        expect(model.POST_DEFAULTS).toEqual(fixture.defaults);
        expect({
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
        }).toEqual(fixture.limits);
        expect(model.POST_TEXT_CAPS).toEqual(fixture.textCaps);
    });

    it("estimates reading time like the composer", () => {
        expect(model.READING_WPM).toEqual(fixture.readingWpm);
        expect(fixture.readingCases.length).toBeGreaterThan(0);
        for (const { words, locale, minutes } of fixture.readingCases) {
            expect(model.postReadingMinutes(words, locale), `${words} words (${locale})`).toBe(minutes);
        }
    });
});
