import type { AnyToolDefinition } from "../types";

import { draftGet } from "./draft_get";
import { draftUpdate } from "./draft_update";
import { mediaImportUrl } from "./media_import_url";
import { mediaList } from "./media_list";
import { pageCreate } from "./page_create";
import { pagesList } from "./pages_list";
import { postCreate } from "./post_create";
import { postTaxonomyList } from "./post_taxonomy_list";
import { postsList } from "./posts_list";

/** The `content` tool set (`docs/mcp.md` §5.7), in the order of its table. */
export const tools: AnyToolDefinition[] = [
    pagesList,
    pageCreate,
    postsList,
    postCreate,
    postTaxonomyList,
    draftGet,
    draftUpdate,
    mediaList,
    mediaImportUrl,
];
