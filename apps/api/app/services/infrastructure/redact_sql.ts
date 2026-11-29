/**
 * Strip literal values out of SQL before it leaves the api (long-running queries from
 * `pg_stat_activity`, `pg_stat_statements` text): quoted strings (including `E'…'` escapes and
 * doubled quotes), dollar-quoted bodies, and standalone numeric literals become `?`. Identifiers,
 * keywords and bind placeholders (`$1`) survive so the query shape stays readable. Whitespace is
 * collapsed and the result truncated to `max` characters (with an ellipsis).
 *
 * This is a scanner, not a parser: it errs on the side of removing too much. Comments are dropped
 * entirely because they can carry literals too.
 */
export function redactSql(sql: string | null | undefined, max = 300): string {
    if (!sql) return "";
    let out = "";
    let i = 0;
    const n = sql.length;
    while (i < n) {
        const ch = sql[i];
        const next = sql[i + 1];

        if (ch === "-" && next === "-") {
            while (i < n && sql[i] !== "\n") i++;
            out += " ";
            continue;
        }
        if (ch === "/" && next === "*") {
            const end = sql.indexOf("*/", i + 2);
            i = end === -1 ? n : end + 2;
            out += " ";
            continue;
        }
        if (ch === "'" || ((ch === "E" || ch === "e") && next === "'" && !isIdentChar(sql[i - 1]))) {
            i = skipQuoted(sql, ch === "'" ? i : i + 1);
            out += "?";
            continue;
        }
        if (ch === "$") {
            const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
            if (tag) {
                const end = sql.indexOf(tag[0], i + tag[0].length);
                i = end === -1 ? n : end + tag[0].length;
                out += "?";
                continue;
            }
            const param = /^\$\d+/.exec(sql.slice(i));
            if (param) {
                out += param[0];
                i += param[0].length;
                continue;
            }
        }
        if (ch === '"') {
            const end = sql.indexOf('"', i + 1);
            const stop = end === -1 ? n : end + 1;
            out += sql.slice(i, stop);
            i = stop;
            continue;
        }
        if (isDigit(ch) && !isIdentChar(sql[i - 1])) {
            const num = /^\d+(\.\d+)?([eE][+-]?\d+)?/.exec(sql.slice(i));
            if (num && !isIdentChar(sql[i + num[0].length])) {
                out += "?";
                i += num[0].length;
                continue;
            }
        }
        out += ch;
        i++;
    }
    const collapsed = out.replace(/\s+/g, " ").trim();
    return collapsed.length > max ? `${collapsed.slice(0, max - 1)}…` : collapsed;
}

/** Index just past the closing quote of a single-quoted literal starting at `start`. */
function skipQuoted(sql: string, start: number): number {
    let i = start + 1;
    while (i < sql.length) {
        if (sql[i] === "\\") {
            i += 2;
            continue;
        }
        if (sql[i] === "'") {
            if (sql[i + 1] === "'") {
                i += 2;
                continue;
            }
            return i + 1;
        }
        i++;
    }
    return sql.length;
}

function isDigit(ch: string | undefined): boolean {
    return ch !== undefined && ch >= "0" && ch <= "9";
}

function isIdentChar(ch: string | undefined): boolean {
    return ch !== undefined && /[A-Za-z0-9_$.]/.test(ch);
}
