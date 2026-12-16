/** Runs the hook the way Claude Code does: tool input as JSON on stdin, exit code 2 when it blocks. Run: node --test .claude/hooks */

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

function exitCode(command, cwd = tmpdir()) {
    return spawnSync(process.execPath, [HOOK], {
        input: JSON.stringify({ tool_input: { command }, cwd }),
    }).status;
}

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
];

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
];

for (const [name, command, cwd] of blocked) {
    test(`blocks ${name}`, () => assert.equal(exitCode(command, cwd), 2));
}

for (const [name, command, cwd] of allowed) {
    test(`allows ${name}`, () => assert.equal(exitCode(command, cwd), 0));
}
