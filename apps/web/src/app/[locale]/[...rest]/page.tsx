import { notFound } from "next/navigation";

/** Any unmatched path under a locale renders the shop's own 404 (inside the shop shell). */
export default function CatchAll() {
    notFound();
}
