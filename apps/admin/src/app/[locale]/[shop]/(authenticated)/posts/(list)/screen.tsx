import { ClientMessages } from "#/lib/i18n/client-messages";
import { PostsList } from "#/views/posts/list/posts-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function PostsScreen() {
    return (
        <ClientMessages namespaces={["Posts", "PostEditor.preview"]}>
            <PostsList />
        </ClientMessages>
    );
}
