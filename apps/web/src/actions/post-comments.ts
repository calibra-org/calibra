"use server";

import { getTranslations } from "next-intl/server";

import { type ActionResult, fail, invalid, ok } from "#/actions/result";
import { apiServer } from "#/lib/api";
import { type AnyComment, COMMENT_BODY_MAX, type PostComment } from "#/lib/blog/comments";

/**
 * Blog comments «دیدگاه‌ها» (members only: the API answers a guest with 401, and the client sends
 * guests to sign in before they can type). Each write returns the comment as the API saved it, which
 * the client puts into the comments query in place of its optimistic copy.
 */

const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

async function badInput(): Promise<ActionResult<never>> {
    const t = await getTranslations("errors");
    return invalid(t("generic"), null, "E_VALIDATION");
}

/** A new comment, or (`parentId`) a reply; `authorName` only matters when the profile has no name. */
export async function postComment(
    postId: number,
    input: { body: string; parentId?: number | null; authorName?: string | null },
): Promise<ActionResult<PostComment>> {
    const body = typeof input.body === "string" ? input.body : "";
    if (!positive(postId) || body.length === 0 || body.length > COMMENT_BODY_MAX * 2) return badInput();
    if (input.parentId !== undefined && input.parentId !== null && !positive(input.parentId)) return badInput();
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/storefront/posts/{id}/comments", {
            params: { path: { id: postId } },
            body: {
                body,
                ...(input.parentId ? { parent_id: input.parentId } : {}),
                ...(input.authorName?.trim() ? { author_name: input.authorName.trim() } : {}),
            },
        });
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

/** The author's edit, inside the API's edit window. */
export async function editComment(postId: number, commentId: number, body: string): Promise<ActionResult<PostComment>> {
    if (!positive(postId) || !positive(commentId) || typeof body !== "string" || body.length === 0) return badInput();
    try {
        const api = await apiServer();
        const { data } = await api.storefront.PATCH("/api/v1/storefront/posts/{id}/comments/{commentId}", {
            params: { path: { id: postId, commentId } },
            body: { body },
        });
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

/** The author deletes their comment (and the replies under it), inside the edit window. */
export async function deleteComment(postId: number, commentId: number): Promise<ActionResult<null>> {
    if (!positive(postId) || !positive(commentId)) return badInput();
    try {
        const api = await apiServer();
        await api.storefront.DELETE("/api/v1/storefront/posts/{id}/comments/{commentId}", {
            params: { path: { id: postId, commentId } },
        });
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}

/** Like (`1`), dislike (`-1`) or take the vote back (`null`); returns the comment's saved counters. */
export async function voteComment(postId: number, commentId: number, vote: 1 | -1 | null): Promise<ActionResult<AnyComment>> {
    if (!positive(postId) || !positive(commentId) || (vote !== null && vote !== 1 && vote !== -1)) return badInput();
    try {
        const api = await apiServer();
        const params = { path: { id: postId, commentId } };
        const { data } =
            vote === null
                ? await api.storefront.DELETE("/api/v1/storefront/posts/{id}/comments/{commentId}/vote", { params })
                : await api.storefront.PUT("/api/v1/storefront/posts/{id}/comments/{commentId}/vote", {
                      params,
                      body: { value: vote },
                  });
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}
