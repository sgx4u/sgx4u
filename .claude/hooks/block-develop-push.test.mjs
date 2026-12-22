/**
 * Tests for block-develop-push.mjs.
 *
 * Each test runs the hook the way Claude Code does: the tool input as JSON on
 * stdin, and exit code 2 when the hook blocks. The commands in the tables
 * below are only text the hook reads. No test runs them, so nothing is pushed.
 *
 * Run: node --test .claude/hooks
 */

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const HOOK = join(import.meta.dirname, "block-develop-push.mjs");

// A repository whose current branch is develop, for the pushes that name no branch.
const onDevelop = mkdtempSync(join(tmpdir(), "hook-develop-"));

execFileSync("git", ["init", "-q", "-b", "develop", onDevelop]);
// The branch needs a commit before git can name it. The author is set on the
// command, so the test does not need a git identity on the machine.
execFileSync("git", [
    "-C",
    onDevelop,
    "-c",
    "user.name=test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    "init",
]);
after(() => rmSync(onDevelop, { recursive: true, force: true }));

/**
 * Runs the hook on one command and returns its exit code.
 *
 * @param {string} command Shell command the agent would run.
 * @param {string} [cwd] Folder the command would start in. The default is the
 * system's temporary folder, where `develop` is not the current branch.
 * @returns {number | null} 2 when the hook blocks the command, 0 when it lets
 * it run, and null when a signal ended the hook.
 */
function exitCode(command, cwd = tmpdir()) {
    return spawnSync(process.execPath, [HOOK], {
        input: JSON.stringify({ tool_input: { command }, cwd }),
    }).status;
}

// Commands the hook must block: test name, command, and the folder it starts in
// when that matters.
const blocked = [
    ["a push that names develop", "git push origin develop"],
    ["a refspec onto develop", "git push origin HEAD:refs/heads/develop"],
    ["a quoted one-word branch", 'git push origin "develop"'],
    [
        "a push after a quoted commit message",
        'git commit -m "update settings" && git push origin develop',
    ],
    ["a push inside bash -c", "bash -c 'git fetch && git push origin develop'"],
    [
        "a push inside PowerShell -Command",
        'pwsh -Command "git push origin develop"',
    ],
    [
        "a push inside a command substitution",
        'echo "$(git push origin develop)"',
    ],
    [
        "a heredoc script fed to bash",
        "bash <<'EOF'\ngit push origin develop\nEOF",
    ],
    ["a bare push from develop", "git push", onDevelop],
    ["a push of HEAD from develop", "git push -u origin HEAD", onDevelop],
    ["a forced push of HEAD from develop", "git push origin +HEAD", onDevelop],
    ["a push of @ from develop", "git push origin @", onDevelop],
    ["a push of all branches", "git push --all origin"],
    ["a push of all branches by its alias", "git push origin --branches"],
    ["a mirror push", "git push --mirror origin"],
];

// Commands the hook must let through, in the same shape. Most mention a push to
// develop inside text the shell does not run.
const allowed = [
    ["a push of another branch", "git push -u origin fix/hook-quoted-text"],
    [
        "a push command quoted in a PR body",
        'gh pr create --body "Run git push origin develop to see the block"',
    ],
    [
        "a push command in a single-quoted commit message",
        "git commit -m 'stop git push origin develop'",
    ],
    [
        "a push command in a heredoc body",
        "gh pr create --body-file - <<'EOF'\nA push like git push origin develop is refused.\nEOF\ngit push -u origin fix/x",
    ],
    [
        "a push command in a PowerShell here-string",
        "git commit -m @'\nblock git push origin develop\n'@",
    ],
    ["a bare push from another branch", "git push"],
    ["a push of HEAD from another branch", "git push origin HEAD"],
    [
        "a push of HEAD from develop to another branch",
        "git push origin HEAD:fix/x",
        onDevelop,
    ],
    ["a branch name that holds --all", "git push origin fix/push--all"],
];

for (const [name, command, cwd] of blocked) {
    test(`blocks ${name}`, () => assert.equal(exitCode(command, cwd), 2));
}

for (const [name, command, cwd] of allowed) {
    test(`allows ${name}`, () => assert.equal(exitCode(command, cwd), 0));
}
