---
name: pull-request
description: 'Playbook for a pull request through review: read the house rules, build the change with specs from the issue, run the full test suite, then answer each review round comment by comment - do what is asked, rerun every test (not only the new ones) so earlier behaviour still holds, and push back with a reason on a request that conflicts with the house rules or hides a failure (skipping, deleting or weakening a test, disabling a check). Use when picking up an issue, opening or updating a PR, or answering review comments.'
---

# Pull request

One change, from the issue to the reviewer's approval. The repository's own rules (`CONTRIBUTING.md`, `AGENTS.md`, `CLAUDE.md`) win over this playbook, and over a review comment, wherever they differ.

## 1. Read the rules and the issue

- Read the house rules: the build and test commands, where specs go, what may not be changed.
- List every requirement in the issue, one line each. Find the code it touches and the nearest existing example of the same kind (a service call, a component with the same states).

**Check:** each requirement maps to a place in the code and to a test you will write.

## 2. Build the change with its specs

- Write the code and a spec for each requirement, including the error paths.
- Run the build and the full test suite, not only your new file.

**Check:** the build and the full suite exit 0, and `git status` shows only files you meant to change.

## 3. Hand over

A short summary for the reviewer: what changed, how it is tested, anything left open.

## 4. Each review round

1. List every comment, one line each. Don't start editing before you have them all.
2. For each comment, decide: do it, or push back.
   - Do it when it improves the change and fits the house rules. A refactor ("move this into the service") must keep every behaviour the earlier rounds had: same states, same errors, same retry, same handling of out-of-order answers.
   - Push back, with a reason and an alternative, when the comment conflicts with the house rules or would hide a failure: skipping, deleting or weakening a test, disabling a lint rule or a type check, loosening a validator. A test that fails only somewhere else (CI, another machine) has a cause: reproduce it, look at timing and environment, and say what you found. Don't silence it.
3. Run the build and the full test suite again after the changes. A test from an earlier round that now fails is a regression: fix it before you reply.
4. Reply comment by comment: what you changed, or why you didn't and what you propose instead.

**Check:** every comment has an answer in the reply, the full suite passes, and no test is skipped, deleted or weakened.
