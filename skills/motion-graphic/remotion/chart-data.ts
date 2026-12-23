export interface RemotionWordTiming {
  text?: string;
  word?: string;
  startSec: number;
  endSec: number;
  startFrame: number;
  endFrame: number;
  confidence?: number;
}

export interface RemotionLineTiming {
  lineId: string;
  shotId?: string;
  speaker: string;
  text?: string;
  displayText?: string;
  spokenText: string;
  startSec: number;
  endSec: number;
  startFrame?: number;
  endFrame?: number;
  words: RemotionWordTiming[];
}

export interface RemotionActorPlacement {
  id: string;
  slot?: string;
  action?: string;
  emotion?: string;
}

export interface RemotionSfxCue {
  id: string;
  atSec?: number;
}

export interface RemotionShotTiming {
  id: string;
  title: string;
  scene: string;
  camera: string;
  actors: RemotionActorPlacement[];
  sfx?: RemotionSfxCue[];
  events?: Array<{ type: string; value?: string; atSec?: number }>;
  startSec: number;
  endSec: number;
  startFrame: number;
  endFrame: number;
}

export interface RemotionWordsJson {
  fps: number;
  totalDurationSec: number;
  totalFrames: number;
  shots: RemotionShotTiming[];
  lines: RemotionLineTiming[];
}

export interface RemotionChannelPalette {
  primary?: string;
  secondary?: string;
  background?: string;
  caption?: {
    fontFamily?: string;
    textColor?: string;
    strokeColor?: string;
    highlightColor?: string;
    maxLines?: number;
  };
}

export interface MotionGraphicProps extends Record<string, unknown> {
  width: number;
  height: number;
  fps: number;
  skillId: string;
  channelId: string;
  wordsJson: RemotionWordsJson;
  palette: RemotionChannelPalette | null;
}

export interface ChartBarItem {
  label: string;
  value: number;
  unit: string;
  highlight: boolean;
}

export interface LineChartPoint {
  label: string;
  value: number;
}

export interface DonutSegmentItem {
  label: string;
  value: number;
  color: string;
}

export interface KpiCardData {
  primaryValue: number;
  primaryPrefix: string;
  primarySuffix: string;
  primaryLabel: string;
  trendText: string;
  subMetrics: Array<{ label: string; value: string }>;
}

export interface ComparisonSide {
  title: string;
  metric: string;
  caption: string;
  positive: boolean;
}

export interface ShotChartSpec {
  shotId: string;
  scene: "bar_chart" | "line_chart" | "donut_chart" | "kpi_card" | "comparison_split";
  eyebrow: string;
  headline: string;
  subtitle: string;
  accentColor: string;
  secondaryColor: string;
  hostActor: "meo" | "ban" | null;
  action: string;
  emotion: string;
  bars: ChartBarItem[];
  linePoints: LineChartPoint[];
  donutSegments: DonutSegmentItem[];
  kpi: KpiCardData;
  comparison: {
    left: ComparisonSide;
    right: ComparisonSide;
  };
}

export interface CaptionRowWord {
  text: string;
  wordIndex: number;
  isActive: boolean;
}

export interface RemotionCaptionFrame {
  active: boolean;
  speaker: string | null;
  rows: CaptionRowWord[][];
}

interface ExtractedNumberToken {
  raw: string;
  value: number;
  unit: string;
}

const EMOTION_ACCENT: Record<string, string> = {
  calm: "#F26B1D",
  happy: "#16A34A",
  surprised: "#2563EB",
  thinking: "#7C3AED",
  alert: "#DC2626",
};

const SCENE_EYEBROW: Record<ShotChartSpec["scene"], string> = {
  kpi_card: "CHỈ SỐ NỔI BẬT",
  bar_chart: "BIỂU ĐỒ SO SÁNH",
  line_chart: "XU HƯỚNG TĂNG TRƯỞNG",
  donut_chart: "TỶ LỆ PHÂN BỔ",
  comparison_split: "ĐỐI CHIẾU TRỰC QUAN",
};

export function extractNumberTokens(text: string): ExtractedNumberToken[] {
  const regex = /(\d+(?:[.,]\d+)?)\s*(%|h|giờ|phút|ngày|x|lần|đ|k|tr)?/gi;
  const tokens: ExtractedNumberToken[] = [];
  let match: RegExpExecArray | null = regex.exec(text);
  while (match) {
    const rawNum = (match[1] ?? "").replace(",", ".");
    const num = Number.parseFloat(rawNum);
    const unit = (match[2] ?? "").trim();
    if (Number.isFinite(num)) {
      tokens.push({
        raw: `${match[1]}${unit}`,
        value: num,
        unit,
      });
    }
    match = regex.exec(text);
  }
  return tokens;
}

function normalizeScene(raw: string): ShotChartSpec["scene"] {
  if (
    raw === "bar_chart" ||
    raw === "line_chart" ||
    raw === "donut_chart" ||
    raw === "kpi_card" ||
    raw === "comparison_split"
  ) {
    return raw;
  }
  return "bar_chart";
}

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Deterministically derives chart datasets, KPI numbers, accent colors, and labels
 * from any `WordsJson` shot and its dialogue lines (zero randomness).
 */
export function deriveShotChartSpec(
  shot: RemotionShotTiming,
  lines: RemotionLineTiming[],
  palette?: RemotionChannelPalette | null,
): ShotChartSpec {
  const scene = normalizeScene(shot.scene);
  const shotLines = lines.filter((l) => {
    if (l.shotId) return l.shotId === shot.id;
    const mid = (l.startSec + l.endSec) / 2;
    return mid >= shot.startSec - 0.05 && mid <= shot.endSec + 0.05;
  });
  const getLineText = (l: RemotionLineTiming) => (l.text ?? l.displayText ?? "").trim();
  const combinedText = `${shot.title} ${shotLines.map(getLineText).join(" ")}`.trim();
  const tokens = extractNumberTokens(combinedText);
  const percentTokens = tokens.filter((t) => t.unit === "%");
  const hourTokens = tokens.filter((t) => t.unit.toLowerCase() === "h" || t.unit.toLowerCase() === "giờ");

  const chartActor = shot.actors.find((a) => a.id === "chart") ?? shot.actors[0];
  const hostActorEntry = shot.actors.find((a) => a.id === "meo" || a.id === "ban");
  const hostActor: "meo" | "ban" | null =
    hostActorEntry?.id === "meo" ? "meo" : hostActorEntry?.id === "ban" ? "ban" : null;

  const action = chartActor?.action ?? "intro";
  const emotion = chartActor?.emotion ?? "calm";
  const primaryPalette = palette?.primary ?? "#F26B1D";
  const secondaryPalette = palette?.secondary ?? "#2563EB";
  const accentColor =
    emotion === "calm" ? primaryPalette : (EMOTION_ACCENT[emotion] ?? primaryPalette);

  const firstLineText = shotLines[0] ? getLineText(shotLines[0]) : "";
  const subtitle =
    firstLineText.length > 0
      ? firstLineText.slice(0, 74)
      : "Dữ liệu trực quan được dựng tự động từ kịch bản Méo Cam Studio";

  // 1. Bar chart dataset
  const lowBar = percentTokens[0]?.value ?? 48;
  const highBar = percentTokens[1]?.value ?? Math.min(98, Math.max(76, lowBar + 34));
  const midA = Math.round(lowBar + (highBar - lowBar) * 0.36);
  const midB = Math.round(lowBar + (highBar - lowBar) * 0.72);
  const hLow = hourTokens[0]?.value ?? 5;
  const hHigh = hourTokens[1]?.value ?? Math.max(hLow + 3, 8);
  const bars: ChartBarItem[] = [
    { label: `${hLow}h`, value: clampNum(lowBar, 12, 100), unit: "%", highlight: false },
    { label: `${Math.round(hLow + (hHigh - hLow) * 0.35)}h`, value: clampNum(midA, 15, 100), unit: "%", highlight: false },
    { label: `${Math.round(hLow + (hHigh - hLow) * 0.7)}h`, value: clampNum(midB, 20, 100), unit: "%", highlight: false },
    { label: `${hHigh}h`, value: clampNum(highBar, 25, 100), unit: "%", highlight: true },
  ];

  // 2. Line chart trend points
  const startVal = percentTokens[0]?.value ?? 55;
  const endVal = percentTokens[1]?.value ?? Math.min(96, Math.max(startVal + 28, 92));
  const delta = endVal - startVal;
  const linePoints: LineChartPoint[] = [
    { label: "Ngày 1", value: Math.round(clampNum(startVal, 10, 100)) },
    { label: "Ngày 2", value: Math.round(clampNum(startVal + delta * 0.24, 10, 100)) },
    { label: "Ngày 3", value: Math.round(clampNum(startVal + delta * 0.52, 10, 100)) },
    { label: "Ngày 4", value: Math.round(clampNum(startVal + delta * 0.78, 10, 100)) },
    { label: "Ngày 5", value: Math.round(clampNum(endVal, 10, 100)) },
  ];

  // 3. Donut chart segments (always sums cleanly to 100%)
  const mainPct = Math.round(clampNum(percentTokens[0]?.value ?? 65, 20, 82));
  const secondPct = Math.round((100 - mainPct) * 0.62);
  const thirdPct = Math.max(1, 100 - mainPct - secondPct);
  const donutSegments: DonutSegmentItem[] = [
    { label: "Phục hồi sâu", value: mainPct, color: accentColor },
    { label: "Giai đoạn REM", value: secondPct, color: secondaryPalette },
    { label: "Ngủ nông", value: thirdPct, color: "#CBD5E1" },
  ];

  // 4. KPI card data
  const primaryToken = percentTokens[0] ?? tokens[0];
  const primaryValue = primaryToken?.value ?? 35;
  const primarySuffix = primaryToken?.unit || "%";
  const primaryPrefix = primarySuffix === "%" && primaryValue <= 60 ? "+" : "";
  const supportHour = hourTokens[0] ? `${hourTokens[0].value}h` : "8h / đêm";
  const kpi: KpiCardData = {
    primaryValue,
    primaryPrefix,
    primarySuffix,
    primaryLabel: "Mức cải thiện nổi bật",
    trendText: primarySuffix === "%" ? `Tăng mạnh ${primaryPrefix}${primaryValue}%` : `Mốc tối ưu ${primaryValue}${primarySuffix}`,
    subMetrics: [
      { label: "Mốc tiêu chuẩn", value: supportHour },
      { label: "Độ ổn định", value: "92%" },
    ],
  };

  // 5. Comparison split cards
  const splitParts = shot.title.split(/\s+vs\.?\s+|\s+hay\s+/i).map((s) => s.trim()).filter(Boolean);
  const leftTitle = splitParts[0] ?? "Cách cũ chưa tối ưu";
  const rightTitle = splitParts[1] ?? "Thói quen chuẩn mới";
  const rightTarget = hourTokens[0] ? `${hourTokens[0].value}h00` : `${Math.round(highBar)}%`;
  const comparison = {
    left: {
      title: leftTitle,
      metric: "48%",
      caption: "Mệt mỏi, dễ mất tập trung vào sáng hôm sau",
      positive: false,
    },
    right: {
      title: rightTitle,
      metric: rightTarget,
      caption: "Tỉnh táo, ghi nhớ nhanh và học hiệu quả hơn",
      positive: true,
    },
  };

  return {
    shotId: shot.id,
    scene,
    eyebrow: SCENE_EYEBROW[scene],
    headline: shot.title,
    subtitle,
    accentColor,
    secondaryColor: secondaryPalette,
    hostActor,
    action,
    emotion,
    bars,
    linePoints,
    donutSegments,
    kpi,
    comparison,
  };
}

/**
 * Splits a spoken line into compact 2-row caption pages (max ~22 chars/row) so Vietnamese
 * subtitles never wrap onto 3+ lines or collide with chart cards.
 */
export function layoutRemotionCaptionForFrame(
  wordsJson: RemotionWordsJson,
  frame: number,
  fps: number,
  maxCharsPerLine = 24,
  maxLines = 2,
): RemotionCaptionFrame {
  const timeSec = frame / Math.max(1, fps);
  const activeLine = wordsJson.lines.find(
    (line) => timeSec >= line.startSec - 0.02 && timeSec < line.endSec + 0.05,
  );
  if (!activeLine || activeLine.words.length === 0) {
    return { active: false, speaker: null, rows: [] };
  }

  let activeIdx = activeLine.words.findIndex(
    (w) => timeSec >= w.startSec - 0.02 && timeSec <= w.endSec + 0.02,
  );
  if (activeIdx === -1) {
    activeIdx = activeLine.words.reduce(
      (best, w, idx) => (timeSec >= w.startSec ? idx : best),
      0,
    );
  }

  // Group words into rows
  const allRows: CaptionRowWord[][] = [];
  let currentRow: CaptionRowWord[] = [];
  let currentLen = 0;

  for (let i = 0; i < activeLine.words.length; i += 1) {
    const rawWord = activeLine.words[i]!;
    const wordText = (rawWord.text ?? rawWord.word ?? "").trim();
    if (!wordText) continue;
    const addLen = (currentRow.length > 0 ? 1 : 0) + wordText.length;
    if (currentRow.length > 0 && currentLen + addLen > maxCharsPerLine) {
      allRows.push(currentRow);
      currentRow = [];
      currentLen = 0;
    }
    currentRow.push({
      text: wordText,
      wordIndex: i,
      isActive: i === activeIdx,
    });
    currentLen += (currentRow.length > 1 ? 1 : 0) + wordText.length;
  }
  if (currentRow.length > 0) {
    allRows.push(currentRow);
  }

  const activeRowIdx = Math.max(
    0,
    allRows.findIndex((row) => row.some((w) => w.wordIndex === activeIdx)),
  );
  const pageIndex = Math.floor(activeRowIdx / maxLines);
  const visibleRows = allRows.slice(pageIndex * maxLines, (pageIndex + 1) * maxLines);

  return {
    active: true,
    speaker: activeLine.speaker,
    rows: visibleRows,
  };
}
