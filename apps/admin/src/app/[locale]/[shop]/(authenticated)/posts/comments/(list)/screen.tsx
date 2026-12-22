import { ClientMessages } from "#/lib/i18n/client-messages";
import { PostCommentsList } from "#/views/posts/comments/post-comments-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function PostsCommentsScreen() {
    return (
        <ClientMessages namespaces={["PostComments"]}>
            <PostCommentsList />
        </ClientMessages>
    );
}
