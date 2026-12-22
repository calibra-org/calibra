import { ClientMessages } from "#/lib/i18n/client-messages";
import { PostTagsList } from "#/views/posts/tags/post-tags-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function PostsTagsScreen() {
    return (
        <ClientMessages namespaces={["PostTags"]}>
            <PostTagsList />
        </ClientMessages>
    );
}
