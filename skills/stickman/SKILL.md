# Skill: stickman

Genre: Expressive 2D stick-figure explainer and story video on clean paper/whiteboard/sketch backgrounds (9:16 vertical video).
Engine: Playwright Chromium + Canvas2D (`init(data)`, `renderFrame(f)`).
Core integration: Zero changes to core (`packages/*`, `apps/*`). Uses shared deterministic easing and offline Be Vietnam Pro Vietnamese captions from `packages/shared-scene`.

## Visual Highlights
- Crisp dark-ink stick figures with smooth quadratic Bezier limbs and distinct channel silhouettes:
  - `meo`: orange cat-ear cap and orange scarf accent.
  - `ban`: cream/blue bunny ears and sunny-yellow scarf accent.
- 3 layered backgrounds (`whiteboard`, `notebook`, `street`), each built with 3 explicit depth layers plus grounded baseline anchors.
- Built-in deterministic visual callout reactions for `{sfx: ding|pop|whoosh|buzz}` and explainer poses (`point`, `think`, `celebrate`, `shrug`, `talk`, `run`, `wave`, `idle`).
