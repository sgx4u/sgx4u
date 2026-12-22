/**
 * Checks whether a pull request from an outside contributor changes a
 * protected core file.
 *
 * .github/workflows/protected-files.yml runs this script on
 * pull_request_target. The workflow never checks out the pull request, so
 * this script, the rules file, and the list of changed files all come from
 * trusted sources: the base repository's default branch and the GitHub API.
 *
 * The rules file has two sections. [exempt-authors] lists pull request
 * authors that skip the check, and [protected] lists the patterns that
 * outside contributors may not change without owner review. Pattern syntax:
 *
 * - `path/to/file` matches that exact file.
 * - `folder/` followed by `**` matches every file under that folder.
 * - A single asterisk matches one path segment, so it never crosses a slash.
 * - `?` matches one character other than a slash.
 *
 * A renamed file counts as changed at both its new and its previous path.
 */

import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Section names of the rules file, without the brackets.
const exemptSection = "exempt-authors";
const protectedSection = "protected";

/**
 * Parses the rules file into exempt authors and protected patterns.
 *
 * Lines that start with `#` are comments, and blank lines are ignored. An
 * entry before any section header, or under an unknown header, is an error, so
 * a typo in a header cannot silently drop a protected pattern.
 *
 * @param {string} text Contents of the rules file.
 * @returns {{ exemptAuthors: string[], protectedPatterns: string[] }}
 */
export function parseRules(text) {
    const exemptAuthors = [];
    const protectedPatterns = [];
    let section = "";

    for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
        const line = rawLine.trim();

        if (line === "" || line.startsWith("#")) {
            continue;
        }

        const header = /^\[([a-z-]+)\]$/.exec(line);

        if (header) {
            section = header[1] ?? "";

            if (section !== exemptSection && section !== protectedSection) {
                throw new Error(
                    `Unknown section [${section}] on line ${index + 1} of the rules file.`,
                );
            }

            continue;
        }

        if (section === exemptSection) {
            exemptAuthors.push(line);
        } else if (section === protectedSection) {
            protectedPatterns.push(line);
        } else {
            throw new Error(
                `Entry "${line}" on line ${index + 1} of the rules file is outside a section.`,
            );
        }
    }

    // An empty list would pass every pull request, so it is an error too.
    if (protectedPatterns.length === 0) {
        throw new Error("The rules file lists no protected patterns.");
    }

    return { exemptAuthors, protectedPatterns };
}

/**
 * Turns one protected pattern into a regular expression for whole paths.
 *
 * A trailing `/**` also matches the folder itself, so a pattern still holds
 * if a path ever names the folder. `*` matches within one segment and `?`
 * matches one character other than a slash. Every other character is literal.
 *
 * @param {string} pattern One pattern from the [protected] section.
 * @returns {RegExp}
 */
export function patternToRegExp(pattern) {
    const folderSuffix = "/**";
    const isFolder = pattern.endsWith(folderSuffix);
    const body = isFolder ? pattern.slice(0, -folderSuffix.length) : pattern;
    let source = "";

    for (const character of body) {
        if (character === "*") {
            source += "[^/]*";
        } else if (character === "?") {
            source += "[^/]";
        } else {
            source += character.replace(/[.+^${}()|[\]\\]/g, "\\$&");
        }
    }

    return new RegExp(`^${source}${isFolder ? "(?:/.*)?" : ""}$`);
}

/**
 * Returns the protected pattern that matches a path, or undefined.
 *
 * @param {string} filePath Repository-relative path with forward slashes.
 * @param {string[]} protectedPatterns Patterns from the rules file.
 * @returns {string | undefined}
 */
export function matchingPattern(filePath, protectedPatterns) {
    return protectedPatterns.find((pattern) =>
        patternToRegExp(pattern).test(filePath),
    );
}

/**
 * Decides the check result for one pull request.
 *
 * Exempt authors pass without looking at files. For everyone else, every
 * changed path is tested, including the previous path of a rename.
 *
 * @param {object} input
 * @param {string} input.author Login of the pull request author.
 * @param {{ filename: string, previous_filename?: string }[]} input.files Files from the pull request files API.
 * @param {{ exemptAuthors: string[], protectedPatterns: string[] }} input.rules Parsed rules file.
 * @returns {{ status: "exempt" | "passed" | "failed", touched: { path: string, pattern: string, renamedTo?: string }[] }}
 */
export function evaluatePullRequest({ author, files, rules }) {
    // GitHub logins are not case-sensitive.
    const normalizedAuthor = author.toLowerCase();
    const isExempt = rules.exemptAuthors.some(
        (exemptAuthor) => exemptAuthor.toLowerCase() === normalizedAuthor,
    );

    if (isExempt) {
        return { status: "exempt", touched: [] };
    }

    const touched = [];

    // Paths already in `touched`. One path can appear twice when a file is
    // renamed and another file takes its old name.
    const seen = new Set();

    for (const file of files) {
        const candidates = [
            { path: file.filename },
            ...(file.previous_filename
                ? [{ path: file.previous_filename, renamedTo: file.filename }]
                : []),
        ];

        for (const candidate of candidates) {
            const pattern = matchingPattern(
                candidate.path,
                rules.protectedPatterns,
            );

            if (pattern !== undefined && !seen.has(candidate.path)) {
                seen.add(candidate.path);
                touched.push({
                    path: candidate.path,
                    pattern,
                    ...(candidate.renamedTo
                        ? { renamedTo: candidate.renamedTo }
                        : {}),
                });
            }
        }
    }

    return { status: touched.length > 0 ? "failed" : "passed", touched };
}

/**
 * Builds the Markdown written to the job summary.
 *
 * @param {{ status: "exempt" | "passed" | "failed", touched: { path: string, pattern: string, renamedTo?: string }[] }} result
 * @param {string} author Login of the pull request author.
 * @returns {string}
 */
export function formatSummary(result, author) {
    // Markdown and HTML read these characters as markup, so they are taken out.
    const safeAuthor = author.replace(/[`<>|]/g, "");

    if (result.status === "exempt") {
        return [
            "## Protected core files",
            "",
            `\`${safeAuthor}\` is an exempt author, so this pull request skips the protected core files check.`,
            "",
        ].join("\n");
    }

    if (result.status === "passed") {
        return [
            "## Protected core files",
            "",
            "This pull request does not change any protected core file.",
            "",
        ].join("\n");
    }

    const rows = result.touched.map((entry) => {
        const note = entry.renamedTo
            ? ` (renamed to \`${entry.renamedTo}\`)`
            : "";

        return `| \`${entry.path}\`${note} | \`${entry.pattern}\` |`;
    });

    return [
        "## Protected core files",
        "",
        `This pull request from \`${safeAuthor}\` changes ${result.touched.length} protected core ${result.touched.length === 1 ? "file" : "files"}. The owner must review these core changes before merge.`,
        "",
        "| Protected file | Matched pattern |",
        "| -------------- | --------------- |",
        ...rows,
        "",
        "The protected list is in `.github/protected-files.txt`.",
        "",
    ].join("\n");
}

/**
 * Reads a JSON array of pull request files, as returned by
 * `gh api repos/{owner}/{repo}/pulls/{n}/files --paginate --slurp`.
 *
 * With --slurp, gh wraps each page in an outer array, so both a flat array
 * and an array of pages are accepted.
 *
 * @param {string} text JSON text.
 * @returns {{ filename: string, previous_filename?: string }[]}
 */
export function parseFilesJson(text) {
    const parsed = JSON.parse(text);

    if (!Array.isArray(parsed)) {
        throw new TypeError("The changed files JSON must be an array.");
    }

    return parsed.flat();
}

/**
 * Reads the value after a command-line flag.
 *
 * @param {string} name Flag such as `--rules`.
 * @returns {string | undefined} Undefined when the flag is absent.
 */
function readArgument(name) {
    const index = process.argv.indexOf(name);

    return index === -1 ? undefined : process.argv[index + 1];
}

/** Evaluates the pull request, writes the summary and sets exit code 1 when a protected file changed. */
function main() {
    const rulesPath = readArgument("--rules") ?? ".github/protected-files.txt";
    const filesPath = readArgument("--files");
    const author = readArgument("--author") ?? "";

    if (!filesPath || author === "") {
        throw new Error(
            "Usage: node .github/scripts/protected-files.mjs --author <login> --files <files.json> [--rules <rules.txt>] [--summary <summary.md>]",
        );
    }

    const rules = parseRules(readFileSync(rulesPath, "utf8"));
    const files = parseFilesJson(readFileSync(filesPath, "utf8"));
    const result = evaluatePullRequest({ author, files, rules });
    const summary = formatSummary(result, author);

    process.stdout.write(summary);

    const summaryPath = readArgument("--summary");

    if (summaryPath) {
        appendFileSync(summaryPath, summary);
    }

    if (result.status === "failed") {
        // GitHub Actions shows an `::error` line as an annotation on the run.
        const list = result.touched.map((entry) => entry.path).join(", ");
        process.stdout.write(
            `::error title=Protected core files changed::${author} changed protected core files: ${list}. The owner must review these core changes.\n`,
        );
        process.exitCode = 1;
    }
}

// Only a direct run checks a pull request. An import gets the functions alone.
const isDirectRun =
    process.argv[1] !== undefined &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
    main();
}
