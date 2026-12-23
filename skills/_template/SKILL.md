# Skill Template

Copy this folder to create a new genre skill. Every skill provides:
- `skill.json` — manifest
- `SKILL.md` — genre description for humans and agents
- `prompt.md` — writing and shot rules
- `catalog.json` — valid scene, camera, actor, action, emotion, and sfx ids with one-line descriptions
- `web/` — deterministic `init(data)` and `renderFrame(f)` entry point
- `assets/` — bundled fonts, sfx, music with source and license notes
- `examples/` — at least one runnable `video.md`
- `tests/` — golden-frame and visual standard checks
