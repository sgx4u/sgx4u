/**
 * Claude Code PreToolUse hook that stops an agent's shell command that pushes
 * to `develop`.
 *
 * .claude/settings.json runs this file before every Bash and PowerShell call
 * and passes the call as JSON on stdin. Exit code 2 blocks the call and shows
 * the message on stderr to the agent. Exit code 0 lets the call run.
 *
 * The hook reads the command as text and never runs it. Quoted text and
 * heredoc bodies are taken out first, so a commit message or a pull request
 * body that mentions `git push origin develop` is not blocked. Text the shell
 * would run, such as the argument of `bash -c`, stays in.
 */

import { execFileSync } from "node:child_process";

// A `git push`, with any git options before `push`, such as `-C <folder>`. The
// group captures its arguments, up to the next command separator.
const PUSH = /\bgit\b(?:\s+-\S+(?:\s+\S+)?)*\s+push\b([^;&|\n)]*)/g;
// `develop` as the branch a push writes to: alone, after the `:` of a refspec,
// after the `+` of a forced one, or spelled `refs/heads/develop`. A longer name
// such as `fix/develop` does not match.
const DEVELOP_REFSPEC = /(?:^|[\s:+])(?:refs\/heads\/)?develop(?=\s|$)/;

// The options that push every local branch, so `develop` goes with them.
// `--branches` is git's alias of `--all`.
const PUSHES_EVERY_BRANCH = /(?:^|\s)--(?:all|branches|mirror)(?=\s|$)/;

// A refspec that pushes the current branch to the branch of the same name. `@`
// is git's short form of `HEAD`.
const CURRENT_BRANCH_REFSPEC = /^\+?(?:HEAD|@)$/;

// A quoted string after one of these words is a command the shell runs, not text.
const RUNS_ITS_ARGUMENT =
    /(?:^|\s)(?:-c|eval|-Command|Invoke-Expression|iex)\s*$/i;

// A heredoc fed to one of these programs is a script the shell runs, not text.
const RUNS_ITS_STDIN =
    /^(?:\S*\/)?(?:sh|bash|zsh|dash|ksh|pwsh|powershell)(?:\.exe)?\b/i;

/**
 * Returns the text since the last command separator: the command a heredoc
 * belongs to.
 *
 * @param {string} output Command text read so far.
 * @returns {string}
 */
function currentCommand(output) {
    return output
        .slice(
            Math.max(
                ...[";", "&", "|", "\n", "("].map((c) => output.lastIndexOf(c)),
            ) + 1,
        )
        .trim();
}

/**
 * Returns what stays in the command in place of one quoted string.
 *
 * Text the shell would run stays, with its own quoted text taken out. One
 * word, such as `"develop"`, stays as it is, because it can be a branch name.
 * Any other text, such as a commit message or a pull request body, becomes a
 * placeholder, so a `git push` written inside it is not read as a command.
 *
 * @param {string} content Text between the quotes.
 * @param {string} output Command text before the opening quote.
 * @param {boolean} runsCommands Whether the text holds a command substitution.
 * @returns {string}
 */
function quoted(content, output, runsCommands) {
    if (runsCommands || RUNS_ITS_ARGUMENT.test(output))
        return ` ${stripQuotedText(content)} `;

    if (!/\s/.test(content)) return content;

    return " _ ";
}

/**
 * Returns the command with quoted text and heredoc bodies taken out, except
 * the parts the shell runs.
 *
 * It reads Bash and PowerShell quoting in one pass. A quote or a heredoc that
 * is never closed runs to the end of the command.
 *
 * @param {string} command
 * @returns {string}
 */
function stripQuotedText(command) {
    let output = "";

    // Heredocs opened on the current line, whose bodies start on the next one.
    const heredocs = [];

    for (let i = 0; i < command.length; i++) {
        const char = command[i];

        // PowerShell here-string: @'...'@ or @"..."@, each delimiter on its own line.
        if (
            char === "@" &&
            (command[i + 1] === "'" || command[i + 1] === '"') &&
            command[i + 2]?.match(/[\r\n]/)
        ) {
            const close = command.indexOf(`\n${command[i + 1]}@`, i + 2);
            const end = close === -1 ? command.length : close;
            const body = command.slice(i + 2, end);

            output += quoted(
                body,
                output,
                command[i + 1] === '"' && body.includes("$("),
            );
            i = close === -1 ? command.length : close + 2;
            continue;
        }

        // Single quotes: no escapes and no command substitution inside.
        if (char === "'") {
            const close = command.indexOf("'", i + 1);
            const end = close === -1 ? command.length : close;

            output += quoted(command.slice(i + 1, end), output, false);
            i = end;
            continue;
        }

        // Double quotes: a backslash escapes the next character, and `$(...)` or
        // backticks inside are commands the shell runs.
        if (char === '"') {
            let end = i + 1;

            while (end < command.length && command[end] !== '"')
                end += command[end] === "\\" ? 2 : 1;

            const body = command.slice(i + 1, end);

            output += quoted(
                body,
                output,
                body.includes("$(") || body.includes("`"),
            );
            i = end;
            continue;
        }

        const heredoc = command.slice(i).match(/^<<(-?)\s*(['"]?)([\w.-]+)\2/);

        // A `<` just before is the `<<<` operator, which has no body to skip.
        if (heredoc && command[i - 1] !== "<") {
            heredocs.push({
                tabs: heredoc[1] === "-",
                delimiter: heredoc[3],
                runs: RUNS_ITS_STDIN.test(currentCommand(output)),
            });
            output += " ";
            i += heredoc[0].length - 1;
            continue;
        }

        output += char;

        // Heredoc bodies start on the line after the operator and end at a line holding only the delimiter.
        if (char === "\n" && heredocs.length) {
            for (const { tabs, delimiter, runs } of heredocs.splice(0)) {
                const lines = [];
                let next = i + 1;

                while (next < command.length) {
                    const lineEnd = command.indexOf("\n", next);
                    const line = command
                        .slice(next, lineEnd === -1 ? command.length : lineEnd)
                        .replace(/\r$/, "");

                    next = lineEnd === -1 ? command.length : lineEnd + 1;

                    if ((tabs ? line.replace(/^\t+/, "") : line) === delimiter)
                        break;

                    lines.push(line);
                }

                if (runs) output += `${stripQuotedText(lines.join("\n"))}\n`;

                // The loop's own `i++` then moves to the line after the delimiter.
                i = next - 1;
            }
        }
    }

    return output;
}

/**
 * Reads stdin to its end.
 *
 * @returns {Promise<string>}
 */
function readStdin() {
    return new Promise((resolve) => {
        let data = "";

        process.stdin.on("data", (chunk) => (data += chunk));
        process.stdin.on("end", () => resolve(data));
    });
}

/**
 * Returns the branch checked out in a folder.
 *
 * @param {string} cwd
 * @returns {string} `HEAD` when no branch is checked out, and an empty string
 * when git fails, such as outside a repository.
 */
function currentBranch(cwd) {
    try {
        return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
            cwd,
            encoding: "utf8",
        }).trim();
    } catch {
        return "";
    }
}

/**
 * Checks whether a command holds a `git push` that writes to `develop`: by
 * name, with every other branch, or because `develop` is the current branch.
 *
 * @param {string} command
 * @param {string} cwd Folder the command starts in.
 * @returns {boolean}
 */
function pushesDevelop(command, cwd) {
    for (const match of stripQuotedText(command).matchAll(PUSH)) {
        const args = match[1];

        if (DEVELOP_REFSPEC.test(args) || PUSHES_EVERY_BRANCH.test(args))
            return true;

        const positional = args
            .split(/\s+/)
            .filter((arg) => arg && !arg.startsWith("-"));

        // `git push`, `git push origin` and `git push origin HEAD` push the
        // current branch.
        const pushesCurrentBranch =
            positional.length <= 1 ||
            positional.some((arg) => CURRENT_BRANCH_REFSPEC.test(arg));

        if (pushesCurrentBranch && currentBranch(cwd) === "develop")
            return true;
    }

    return false;
}

const input = JSON.parse((await readStdin()) || "{}");

const command = input.tool_input?.command ?? "";

if (pushesDevelop(command, input.cwd || process.cwd())) {
    process.stderr.write(
        "Blocked: direct pushes to develop are not allowed (AGENTS.md). Push a branch and open a pull request into develop.\n",
    );
    process.exit(2);
}
