"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { EMPTY_PROOF, proofIsEmpty, ReauthField, type ReauthProof, useReauthToken } from "#/components/reauth-field";
import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { toast } from "#/components/ui/toast";
import { useDisconnectAllAi } from "#/lib/queries/ai";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { apiErrorCode } from "#/views/profile/errors";

const REAUTH_ERRORS: ReadonlySet<string> = new Set([
    "E_REAUTH_FAILED",
    "E_REAUTH_REQUIRED",
    "E_REAUTH_CODE_INVALID",
    "E_INVALID_CREDENTIALS",
]);

/**
 * The owner's "disconnect everything" (`docs/mcp.md` §3.5, §4.3): every app and personal token of
 * every member of the shop, behind a re-auth bound to `ai.disconnect_all`. Turning AI off in the
 * policy pauses connections; this ends them.
 */
export function DisconnectAllDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const t = useTranslations("ai.connections.disconnectAll");
    const disconnect = useDisconnectAllAi();
    const reauthToken = useReauthToken("ai.disconnect_all");
    const [proof, setProof] = useState<ReauthProof>(EMPTY_PROOF);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        if (proofIsEmpty(proof)) {
            setError(t("proofRequired"));
            return;
        }
        setBusy(true);
        try {
            const token = await reauthToken(proof);
            const result = await disconnect.mutateAsync({ reauth_token: token });
            toast.add({ title: t("done", { count: result.data.revoked }), timeout: 4000, data: { tone: "success" } });
            onClose();
        } catch (failure) {
            const code = apiErrorCode(failure);
            setError(code !== null && REAUTH_ERRORS.has(code) ? t("wrongProof") : (proxyErrorMessage(failure) ?? t("failed")));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && !busy && onClose()}
            title={t("title")}
            description={t("description")}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose} disabled={busy}>
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="destructive"
                        type="submit"
                        form="ai-disconnect-all-form"
                        isLoading={busy}
                        disabled={busy}
                        data-testid="ai-disconnect-all-confirm"
                    >
                        {t("confirm")}
                    </Button>
                </>
            }
        >
            <form id="ai-disconnect-all-form" onSubmit={submit} className="grid gap-4" noValidate>
                <ReauthField id="ai-disconnect-all-proof" value={proof} onChange={setProof} />
                {error !== null && (
                    <p role="alert" className="text-danger text-ui">
                        {error}
                    </p>
                )}
            </form>
        </Dialog>
    );
}
