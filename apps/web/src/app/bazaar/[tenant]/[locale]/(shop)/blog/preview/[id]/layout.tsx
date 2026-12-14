import type { ReactNode } from "react";

/**
 * One build-time value for the dynamic segment (Cache Components); the placeholder renders the
 * preview's own "invalid link" state. The public URL is `/blog/_preview/{id}?t=…`; the proxy
 * renders it from this folder (`BLOG_PREVIEW_FOLDER`).
 */
export function generateStaticParams(): { id: string }[] {
    return [{ id: "__shell__" }];
}

export default function PostPreviewLayout({ children }: { children: ReactNode }) {
    return children;
}
