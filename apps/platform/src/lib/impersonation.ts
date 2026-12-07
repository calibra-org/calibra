/** The part of `POST /platform/tenants/:id/impersonate`'s answer the console opens. */
export interface ImpersonationGrantLink {
    token: { value: string };
    impersonate_url: string;
}

/**
 * The admin URL an impersonation grant opens: the API's `impersonate_url` (the root-level
 * `/api/impersonate` on the one admin host, `docs/multi-workspace.md` §2.3) with the token in
 * `?token=`. The admin exchanges it for its impersonation cookie and lands on the pinned shop. The
 * URL is taken as the API sent it, never rebuilt from the shop's admin path.
 */
export function impersonationUrl(grant: ImpersonationGrantLink): string {
    const url = new URL(grant.impersonate_url);
    url.searchParams.set("token", grant.token.value);
    return url.toString();
}
