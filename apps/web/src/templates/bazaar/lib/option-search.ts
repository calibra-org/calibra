import { foldSearchText } from "@raayti/links";

/**
 * Whether an option's label answers what the shopper typed: every word of the query starts a word of
 * the label («رضوی» finds «خراسان رضوی»), or the label holds the query with the spaces ignored
 * («چهار محال» finds «چهارمحال و بختیاری»). Arabic and Persian letters, digits of any script and
 * half-spaces read the same.
 */
export function matchesOption(label: string, query: string): boolean {
    const wanted = foldSearchText(query);
    if (wanted === "") return true;
    const text = foldSearchText(label);
    const words = text.split(" ");
    if (wanted.split(" ").every((part) => words.some((word) => word.startsWith(part)))) return true;
    const compact = wanted.replaceAll(" ", "");
    return compact.length > 1 && text.replaceAll(" ", "").includes(compact);
}
