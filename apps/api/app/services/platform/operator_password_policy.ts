import crypto from "node:crypto";

/** Minimum length for a platform-operator password — operators can impersonate any shop's staff. */
export const OPERATOR_PASSWORD_MIN_LENGTH = 12;
const OPERATOR_PASSWORD_MAX_LENGTH = 128;

/** Well-known throwaway passwords (and the dev seed's) that must never guard a real operator. */
const DENYLIST = new Set(["passw0rd1!", "password123!", "calibra123!", "changeme123!", "qwerty123456", "admin123456!"]);

/**
 * Problems with a candidate platform-operator password, empty when it is acceptable. Rules: 12–128
 * characters, at least three of lowercase / uppercase / digit / symbol, not a known throwaway, and not
 * containing the email's local part. Kept separate from the shop-side `passwordRule` (8+ chars)
 * because a console operator holds cross-tenant power.
 */
export function operatorPasswordProblems(password: string, email: string): string[] {
    const problems: string[] = [];
    if (password.length < OPERATOR_PASSWORD_MIN_LENGTH)
        problems.push(`must be at least ${OPERATOR_PASSWORD_MIN_LENGTH} characters`);
    if (password.length > OPERATOR_PASSWORD_MAX_LENGTH)
        problems.push(`must be at most ${OPERATOR_PASSWORD_MAX_LENGTH} characters`);
    const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
    if (classes < 3) problems.push("must mix at least three of: lowercase, uppercase, digits, symbols");
    if (DENYLIST.has(password.toLowerCase())) problems.push("is a well-known password");
    const local = email.split("@")[0]?.toLowerCase() ?? "";
    if (local.length >= 3 && password.toLowerCase().includes(local)) problems.push("must not contain the email name");
    return problems;
}

/** A random operator password (24 base64url chars, ~144 bits) that satisfies {@link operatorPasswordProblems}. */
export function generateOperatorPassword(email: string): string {
    for (;;) {
        const candidate = crypto.randomBytes(18).toString("base64url");
        if (operatorPasswordProblems(candidate, email).length === 0) return candidate;
    }
}
