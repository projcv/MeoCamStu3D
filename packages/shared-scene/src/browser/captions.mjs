/**
 * Deterministic Vietnamese caption layout, word-level highlight sync,
 * face-overlap avoidance, and high-contrast Canvas2D rendering (Section 7).
 */

export const DEFAULT_CAPTION_STYLE = {
  fontFamily: "Be Vietnam Pro",
  textColor: "#FFFFFF",
  strokeColor: "#1B1F27",
  highlightColor: "#FF8A45",
  backdropColor: "rgba(22, 26, 36, 0.72)",
  maxLines: 2,
  maxCharsPerLine: 22,
};

function boxesOverlap(a, b, pad = 0.015) {
  if (!a || !b) return false;
  return !(
    a.maxX + pad < b.minX ||
    a.minX - pad > b.maxX ||
    a.maxY + pad < b.minY ||
    a.minY - pad > b.maxY
  );
}

/**
 * Splits a line's words into sequential pages where EVERY page fits strictly
 * within `maxLines` (default 2) lines of `maxCharsPerLine` characters.
 * Preserves Vietnamese NFC diacritics without ever truncating a word.
 */
export function paginateCaptionWords(words, maxLines = 2, maxCharsPerLine = 22) {
  if (!Array.isArray(words) || words.length === 0) return [];

  const normalized = words.map((w, idx) => ({
    ...w,
    indexInLine: idx,
    displayText: String(w.text ?? "").normalize("NFC"),
  }));

  // First group into visual rows up to maxCharsPerLine
  const rows = [];
  let currentRow = [];
  let currentLen = 0;

  for (const w of normalized) {
    const wordLen = w.displayText.length;
    const added = currentRow.length === 0 ? wordLen : wordLen + 1;
    if (currentRow.length > 0 && currentLen + added > maxCharsPerLine) {
      rows.push(currentRow);
      currentRow = [w];
      currentLen = wordLen;
    } else {
      currentRow.push(w);
      currentLen += added;
    }
  }
  if (currentRow.length > 0) {
    rows.push(currentRow);
  }

  // Group rows into pages of at most `maxLines` rows
  const pages = [];
  for (let i = 0; i < rows.length; i += maxLines) {
    const pageRows = rows.slice(i, i + maxLines);
    const flatWords = pageRows.flat();
    pages.push({
      rows: pageRows,
      startSec: flatWords[0].startSec,
      endSec: flatWords[flatWords.length - 1].endSec,
      wordIndices: new Set(flatWords.map((w) => w.indexInLine)),
    });
  }

  // Rebalance single-page 2-row captions so line 1 and line 2 look visually balanced
  for (const page of pages) {
    if (page.rows.length === 2) {
      const flat = page.rows.flat();
      if (flat.length >= 3) {
        const totalChars = flat.reduce((acc, w) => acc + w.displayText.length + 1, -1);
        let bestSplit = page.rows[0].length;
        let bestDiff = Infinity;
        let accChars = 0;
        for (let s = 1; s < flat.length; s += 1) {
          accChars += flat[s - 1].displayText.length + (s > 1 ? 1 : 0);
          const rightChars = totalChars - accChars - 1;
          const diff = Math.abs(accChars - rightChars);
          if (accChars <= maxCharsPerLine + 2 && rightChars <= maxCharsPerLine + 2 && diff < bestDiff) {
            bestDiff = diff;
            bestSplit = s;
          }
        }
        page.rows = [flat.slice(0, bestSplit), flat.slice(bestSplit)];
      }
    }
  }

  return pages;
}

/**
 * Resolves the exact caption page, active highlighted word, and non-overlapping
 * normalized screen bounds for a given frame timestamp.
 */
export function layoutCaptionsForFrame(wordsJson, timeSec, opts = {}) {
  const style = { ...DEFAULT_CAPTION_STYLE, ...(opts.style ?? {}) };
  const actorFaceBounds = Array.isArray(opts.actorFaceBounds) ? opts.actorFaceBounds : [];
  const lines = Array.isArray(wordsJson?.lines) ? wordsJson.lines : [];

  if (lines.length === 0) {
    return {
      active: false,
      lineId: null,
      speaker: null,
      rows: [],
      activeWordIndex: -1,
      bounds: null,
      overlapsFace: false,
      band: "none",
    };
  }

  // Find active line (small 0.08s tail hold only if not colliding with next line)
  let activeLine = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const nextStart = i + 1 < lines.length ? lines[i + 1].startSec : Infinity;
    const effectiveEnd = Math.min(nextStart - 0.01, line.endSec + 0.08);
    if (timeSec >= line.startSec - 0.02 && timeSec <= effectiveEnd) {
      activeLine = line;
      break;
    }
  }

  if (!activeLine || !Array.isArray(activeLine.words) || activeLine.words.length === 0) {
    return {
      active: false,
      lineId: null,
      speaker: null,
      rows: [],
      activeWordIndex: -1,
      bounds: null,
      overlapsFace: false,
      band: "none",
    };
  }

  // Find active spoken word inside the line
  let activeWordIndex = 0;
  for (let i = 0; i < activeLine.words.length; i += 1) {
    const w = activeLine.words[i];
    if (timeSec >= w.startSec - 0.015) {
      activeWordIndex = i;
    }
  }

  const pages = paginateCaptionWords(activeLine.words, style.maxLines, style.maxCharsPerLine);
  let activePage = pages[0];
  for (const page of pages) {
    if (page.wordIndices.has(activeWordIndex)) {
      activePage = page;
      break;
    }
  }

  const rowCount = activePage.rows.length;
  const maxRowChars = Math.max(
    1,
    ...activePage.rows.map((r) => r.map((w) => w.displayText).join(" ").length),
  );
  const boxHalfW = Math.min(0.44, Math.max(0.18, maxRowChars * 0.0195 + 0.055));
  const boxH = rowCount === 1 ? 0.068 : 0.118;

  // Candidate vertical centers (prefer lower safe third, then lower edge, then upper safe band)
  const candidates = [
    { band: "lower", centerY: 0.835 },
    { band: "lower-low", centerY: 0.885 },
    { band: "upper", centerY: 0.125 },
  ];

  let chosen = null;
  for (const cand of candidates) {
    const bounds = {
      minX: Number(Math.max(0.05, 0.5 - boxHalfW).toFixed(4)),
      maxX: Number(Math.min(0.95, 0.5 + boxHalfW).toFixed(4)),
      minY: Number((cand.centerY - boxH * 0.5).toFixed(4)),
      maxY: Number((cand.centerY + boxH * 0.5).toFixed(4)),
    };
    const overlapsFace = actorFaceBounds.some((fb) => boxesOverlap(bounds, fb, 0.015));
    if (!chosen) {
      chosen = { bounds, overlapsFace, band: cand.band };
    }
    if (!overlapsFace) {
      chosen = { bounds, overlapsFace: false, band: cand.band };
      break;
    }
  }

  return {
    active: true,
    lineId: activeLine.lineId,
    speaker: activeLine.speaker,
    rows: activePage.rows.map((r) =>
      r.map((w) => ({
        text: w.displayText,
        wordIndex: w.indexInLine,
        isActive: w.indexInLine === activeWordIndex,
      })),
    ),
    activeWordIndex,
    bounds: chosen.bounds,
    overlapsFace: chosen.overlapsFace,
    band: chosen.band,
  };
}

/**
 * Draws the resolved Vietnamese caption block onto a 2D overlay canvas
 * using self-hosted Be Vietnam Pro with crisp outline & word-level highlight.
 */
export function drawCaptionsOnCanvas(ctx, layout, width, height, customStyle = {}) {
  if (!layout || !layout.active || !layout.bounds || layout.rows.length === 0) {
    return;
  }

  const style = { ...DEFAULT_CAPTION_STYLE, ...customStyle };
  const fontSize = Math.round(width * 0.051); // ~55px on 1080w
  const lineHeight = Math.round(fontSize * 1.32);
  const padX = Math.round(width * 0.036);
  const padY = Math.round(fontSize * 0.42);
  const fontSpec = `800 ${fontSize}px "${style.fontFamily}", "Segoe UI", sans-serif`;

  ctx.save();
  ctx.font = fontSpec;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  const spaceW = ctx.measureText(" ").width;
  const measuredRows = layout.rows.map((row) => {
    const items = row.map((w) => ({
      ...w,
      width: ctx.measureText(w.text).width,
    }));
    const totalWidth =
      items.reduce((acc, it) => acc + it.width, 0) + Math.max(0, items.length - 1) * spaceW;
    return { items, totalWidth };
  });

  const maxRowW = Math.min(
    width * 0.88,
    Math.max(...measuredRows.map((r) => r.totalWidth)) + padX * 2,
  );
  const boxH = measuredRows.length * lineHeight + padY * 1.4;
  const centerY = ((layout.bounds.minY + layout.bounds.maxY) * 0.5) * height;
  const boxX = (width - maxRowW) * 0.5;
  const boxY = centerY - boxH * 0.5;
  const radius = Math.round(fontSize * 0.42);

  // Subtle high-contrast rounded backdrop card
  ctx.beginPath();
  ctx.moveTo(boxX + radius, boxY);
  ctx.arcTo(boxX + maxRowW, boxY, boxX + maxRowW, boxY + boxH, radius);
  ctx.arcTo(boxX + maxRowW, boxY + boxH, boxX, boxY + boxH, radius);
  ctx.arcTo(boxX, boxY + boxH, boxX, boxY, radius);
  ctx.arcTo(boxX, boxY, boxX + maxRowW, boxY, radius);
  ctx.closePath();
  ctx.fillStyle = style.backdropColor;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.stroke();

  // Render each row word-by-word with crisp dark outline and active word highlight
  const firstRowCenterY = centerY - ((measuredRows.length - 1) * lineHeight) * 0.5;

  for (let r = 0; r < measuredRows.length; r += 1) {
    const row = measuredRows[r];
    let curX = (width - row.totalWidth) * 0.5;
    const rowY = firstRowCenterY + r * lineHeight;

    for (let i = 0; i < row.items.length; i += 1) {
      const item = row.items[i];
      if (item.isActive) {
        // Subtle warm pill glow behind active spoken word
        const pillPadX = 8;
        const pillH = Math.round(fontSize * 1.12);
        const pillX = curX - pillPadX;
        const pillY = rowY - pillH * 0.5;
        const pillW = item.width + pillPadX * 2;
        const pr = 12;
        ctx.beginPath();
        ctx.moveTo(pillX + pr, pillY);
        ctx.arcTo(pillX + pillW, pillY, pillX + pillW, pillY + pillH, pr);
        ctx.arcTo(pillX + pillW, pillY + pillH, pillX, pillY + pillH, pr);
        ctx.arcTo(pillX, pillY + pillH, pillX, pillY, pr);
        ctx.arcTo(pillX, pillY, pillX + pillW, pillY, pr);
        ctx.closePath();
        ctx.fillStyle = "rgba(255, 138, 69, 0.24)";
        ctx.fill();
      }

      ctx.lineWidth = Math.max(6, Math.round(fontSize * 0.18));
      ctx.strokeStyle = style.strokeColor;
      ctx.strokeText(item.text, curX, rowY);

      ctx.fillStyle = item.isActive ? style.highlightColor : style.textColor;
      ctx.fillText(item.text, curX, rowY);

      curX += item.width + spaceW;
    }
  }

  ctx.restore();
}
