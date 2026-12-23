# AGENTS.md — Rules for the building agent

Derived from Section 0 of `PLAN.md` (Méo Cam Studio).

1. Talk to the owner in **Vietnamese**. Code, comments, commits and docs are in English. All UI text and video content are in Vietnamese. (Exception: `docs/test-mN.vi.md` is in Vietnamese per Section 18.)
2. Work milestone by milestone (Section 14). Stop after each one, report, and wait for approval.
3. Do not change the stack in Section 3 on your own. Write the proposal in `docs/decisions.md` and ask.
4. Read the documentation for the pinned version of a library before using it. Do not guess APIs. Code samples in `PLAN.md` are untested.
5. Pin exact versions. Commit `pnpm-lock.yaml` and `uv.lock`.
6. Every milestone ships with tests and an update to `docs/progress.md`. Never report a check as passed unless you ran it.
7. Never commit keys, models, voices or rendered videos. Do not push unless asked.
8. Keep `AGENTS.md` in sync with Section 0 of `PLAN.md`.
9. Fix bugs in core or in the skill, with a regression test. Never patch a single video's output.
10. **There is only one plan: `PLAN.md`.** No V1/V2 files, "phase 2" appendices, addenda or changelog sections that override earlier text. When the owner adds or changes something:
    - Find every affected part (scope, stack, folders, formats, UI, errors, milestones, tests) and rewrite it in place.
    - Remove the replaced text. Two rules for the same thing must never coexist.
    - Check names, ids, commands, section numbers and cross-references stay consistent.
    - If the change contradicts an existing decision, ask before editing.
    - If built code is affected, list the files to change and update them in the same task.
    - History lives in git, not in `PLAN.md`.
11. **Start from an empty folder.** Do not reuse code from any earlier build of this project.
12. Before starting work on any session, confirm `PLAN.md` includes Section 18. If not, stop and ask for it.
