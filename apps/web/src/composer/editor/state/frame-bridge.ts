import { envelope, type FrameMessage, parseFrameMessage, type SectionRect, type ShellMessage } from "../protocol";

type Handler<K extends FrameMessage["kind"]> = (message: Extract<FrameMessage, { kind: K }>) => void;

/**
 * The shell's side of the canvas protocol: attach the iframe, `send()` shell messages, `on()` frame
 * messages. Only messages from the attached frame's window on this origin, in the protocol's shape,
 * reach a handler. The latest section rects are kept for overlays (`rects()`).
 */
export class FrameBridge {
    private frame: HTMLIFrameElement | null = null;
    private handlers = new Map<string, Set<(message: FrameMessage) => void>>();
    private latest: SectionRect[] = [];

    private readonly listener = (event: MessageEvent) => {
        if (event.origin !== window.location.origin || !this.frame || event.source !== this.frame.contentWindow) return;
        const message = parseFrameMessage(event.data);
        if (!message) return;
        if (message.kind === "ready" || message.kind === "rects") this.latest = message.sections;
        for (const handler of this.handlers.get(message.kind) ?? []) handler(message);
    };

    attach(frame: HTMLIFrameElement | null): void {
        this.frame = frame;
        if (frame) window.addEventListener("message", this.listener);
        else window.removeEventListener("message", this.listener);
    }

    send(message: ShellMessage): void {
        this.frame?.contentWindow?.postMessage(envelope(message), window.location.origin);
    }

    on<K extends FrameMessage["kind"]>(kind: K, handler: Handler<K>): () => void {
        const set = this.handlers.get(kind) ?? new Set();
        set.add(handler as (message: FrameMessage) => void);
        this.handlers.set(kind, set);
        return () => set.delete(handler as (message: FrameMessage) => void);
    }

    rects(): SectionRect[] {
        return this.latest;
    }

    /** Whether the page in the frame runs right to left (its `<html dir>`; same origin, so readable). */
    rtl(): boolean {
        try {
            return this.frame?.contentDocument?.documentElement.dir === "rtl";
        } catch {
            return false;
        }
    }
}
