/**
 * The editor's HTTP client: every call goes to the shop's own BFF (`/api/editor/<path>`), carrying
 * the `x-composer: 1` marker, the tab id (the lock belongs to one tab) and the editor's locale. The
 * editor cookie rides along by itself (same origin, httpOnly). Never throws: failures come back as
 * `{ ok: false, status, error }` (status 0 when the network failed).
 */
export interface EditorError {
    code: string;
    message: string;
    holder?: { user_id: number; name: string; since: string } | null;
    revision?: number;
    issues?: { code: string; path: (string | number)[] }[];
}

export type EditorResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: EditorError };

export interface EditorApi {
    tabId: string;
    request<T>(method: "GET" | "PUT" | "POST" | "DELETE", path: string, body?: unknown): Promise<EditorResult<T>>;
    /** Fire-and-forget on page hide (`keepalive`). */
    beacon(method: "PUT" | "DELETE", path: string, body?: unknown): void;
}

export function createEditorApi(tabId: string, locale: string): EditorApi {
    const headers = (json: boolean): Record<string, string> => ({
        "x-composer": "1",
        "x-composer-tab": tabId,
        "x-composer-locale": locale,
        ...(json ? { "content-type": "application/json" } : {}),
    });
    return {
        tabId,
        async request<T>(method: "GET" | "PUT" | "POST" | "DELETE", path: string, body?: unknown): Promise<EditorResult<T>> {
            try {
                const res = await fetch(`/api/editor/${path}`, {
                    method,
                    headers: headers(body !== undefined),
                    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
                    credentials: "same-origin",
                    cache: "no-store",
                });
                if (res.status === 204) return { ok: true, status: 204, data: undefined as T };
                const payload = (await res.json().catch(() => null)) as { data?: T; errors?: EditorError[] } | null;
                if (res.ok) return { ok: true, status: res.status, data: payload?.data as T };
                return {
                    ok: false,
                    status: res.status,
                    error: payload?.errors?.[0] ?? { code: "E_UNKNOWN", message: res.statusText },
                };
            } catch {
                return { ok: false, status: 0, error: { code: "E_NETWORK", message: "network" } };
            }
        },
        beacon(method, path, body) {
            void fetch(`/api/editor/${path}`, {
                method,
                headers: headers(body !== undefined),
                body: body === undefined ? undefined : JSON.stringify(body),
                credentials: "same-origin",
                keepalive: true,
            }).catch(() => undefined);
        },
    };
}
