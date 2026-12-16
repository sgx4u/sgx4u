/** PreToolUse hook: stops an agent's shell command that pushes to `develop`. Exit code 2 blocks the call. */

import { execFileSync } from "node:child_process";

const PUSH = /\bgit\b(?:\s+-\S+(?:\s+\S+)?)*\s+push\b([^;&|\n)]*)/g;
const DEVELOP_REFSPEC = /(?:^|[\s:+])(?:refs\/heads\/)?develop(?=\s|$)/;

// A quoted string after one of these words is a command the shell runs, not text.
const RUNS_ITS_ARGUMENT =
    /(?:^|\s)(?:-c|eval|-Command|Invoke-Expression|iex)\s*$/i;

// A heredoc fed to one of these programs is a script the shell runs, not text.
const RUNS_ITS_STDIN =
    /^(?:\S*\/)?(?:sh|bash|zsh|dash|ksh|pwsh|powershell)(?:\.exe)?\b/i;

// The text since the last command separator: the command a quote or heredoc belongs to.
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
 * Keeps a quoted string's text only where the shell would run it or where it is one word, such as
 * `"develop"`. Multi-word quoted text, such as a commit message or a PR body, is replaced with a
 * placeholder, so a `git push` written inside it is not read as a command.
 */
function quoted(content, output, runsCommands) {
    if (runsCommands || RUNS_ITS_ARGUMENT.test(output))
        return ` ${stripQuotedText(content)} `;

    if (!/\s/.test(content)) return content;

    return " _ ";
}

/** Returns the command with quoted text and heredoc bodies taken out, except the parts the shell runs. */
function stripQuotedText(command) {
    let output = "";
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

        if (char === "'") {
            const close = command.indexOf("'", i + 1);
            const end = close === -1 ? command.length : close;

            output += quoted(command.slice(i + 1, end), output, false);
            i = end;
            continue;
        }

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

                i = next - 1;
            }
        }
    }

    return output;
}

function readStdin() {
    return new Promise((resolve) => {
        let data = "";

        process.stdin.on("data", (chunk) => (data += chunk));
        process.stdin.on("end", () => resolve(data));
    });
}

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

function pushesDevelop(command, cwd) {
    for (const match of stripQuotedText(command).matchAll(PUSH)) {
        const args = match[1];

        if (DEVELOP_REFSPEC.test(args)) return true;

        const positional = args
            .split(/\s+/)
            .filter((arg) => arg && !arg.startsWith("-"));

        // `git push` or `git push origin` pushes the current branch.
        if (positional.length <= 1 && currentBranch(cwd) === "develop")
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
