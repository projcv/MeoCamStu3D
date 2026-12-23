# Tests — `stickman`

Automated unit, parser, guide, Section 7 frame-sweep, determinism, and unchanged-core server integration tests live in `scripts/lib/stickman-skill.test.ts` (auto-discovered by `pnpm test` without modifying `vitest.config.ts` or any core package).

Windows end-to-end Playwright Canvas2D rendering + `git diff` core-unchanged verification lives in `scripts/windows/m6-check.ps1`.
