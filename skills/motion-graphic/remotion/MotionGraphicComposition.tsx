import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  deriveShotChartSpec,
  layoutRemotionCaptionForFrame,
  type MotionGraphicProps,
  type ShotChartSpec,
} from "./chart-data";

const FONT_FAMILY = '"Be Vietnam Pro", "Segoe UI", system-ui, sans-serif';

const HostBadge: React.FC<{ actor: "meo" | "ban" }> = ({ actor }) => {
  const isMeo = actor === "meo";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 20px",
        borderRadius: 18,
        background: isMeo ? "#FFF3E8" : "#EEF6FF",
        border: `2.5px solid ${isMeo ? "#F26B1D" : "#3B82F6"}`,
      }}
    >
      <svg width={40} height={40} viewBox="0 0 40 40">
        {isMeo ? (
          <>
            <polygon points="7,16 12,4 19,13" fill="#F26B1D" />
            <polygon points="33,16 28,4 21,13" fill="#F26B1D" />
            <circle cx={20} cy={23} r={13} fill="#FFFFFF" stroke="#1E2430" strokeWidth={2.5} />
            <circle cx={15} cy={22} r={2.4} fill="#1E2430" />
            <circle cx={25} cy={22} r={2.4} fill="#1E2430" />
            <path d="M16 28 Q20 31 24 28" fill="none" stroke="#1E2430" strokeWidth={2.2} strokeLinecap="round" />
          </>
        ) : (
          <>
            <ellipse cx={14} cy={10} rx={4} ry={9} fill="#60A5FA" stroke="#1E2430" strokeWidth={2} />
            <ellipse cx={26} cy={10} rx={4} ry={9} fill="#60A5FA" stroke="#1E2430" strokeWidth={2} />
            <circle cx={20} cy={24} r={12} fill="#FFFFFF" stroke="#1E2430" strokeWidth={2.5} />
            <circle cx={15.5} cy={23} r={2.3} fill="#1E2430" />
            <circle cx={24.5} cy={23} r={2.3} fill="#1E2430" />
            <path d="M16.5 28.5 Q20 31 23.5 28.5" fill="none" stroke="#1E2430" strokeWidth={2.2} strokeLinecap="round" />
          </>
        )}
      </svg>
      <span
        style={{
          fontFamily: FONT_FAMILY,
          fontSize: 24,
          fontWeight: 700,
          color: "#1E2430",
        }}
      >
        {isMeo ? "Méo Cam" : "Bạn Nhỏ"}
      </span>
    </div>
  );
};

const BarChartView: React.FC<{
  spec: ShotChartSpec;
  shotFrame: number;
  fps: number;
}> = ({ spec, shotFrame, fps }) => {
  const maxVal = Math.max(100, ...spec.bars.map((b) => b.value));
  const chartHeight = 460;
  const barWidth = 148;
  const gap = 46;
  const totalWidth = spec.bars.length * barWidth + (spec.bars.length - 1) * gap;
  const startX = (860 - totalWidth) / 2;

  const pulse =
    spec.action === "highlight"
      ? 1 + 0.03 * Math.sin((shotFrame / fps) * Math.PI * 3)
      : 1;

  return (
    <svg width={860} height={600} viewBox="0 0 860 600" style={{ overflow: "visible" }}>
      {[0, 25, 50, 75, 100].map((tick) => {
        const y = 510 - (tick / maxVal) * chartHeight;
        return (
          <g key={tick}>
            <line
              x1={40}
              y1={y}
              x2={820}
              y2={y}
              stroke="#E2E8F0"
              strokeWidth={2}
              strokeDasharray={tick === 0 ? undefined : "8 8"}
            />
            <text
              x={24}
              y={y + 8}
              textAnchor="end"
              fontFamily={FONT_FAMILY}
              fontSize={22}
              fontWeight={600}
              fill="#64748B"
            >
              {tick}%
            </text>
          </g>
        );
      })}

      {spec.bars.map((bar, idx) => {
        const grow = spring({
          frame: Math.max(0, shotFrame - idx * 4),
          fps,
          config: { damping: 14, stiffness: 120 },
        });
        const h = Math.max(12, (bar.value / maxVal) * chartHeight * grow);
        const x = startX + idx * (barWidth + gap);
        const y = 510 - h;
        const shownValue = Math.round(bar.value * Math.min(1, grow));
        const fill = bar.highlight ? spec.accentColor : "#CBD5E1";

        return (
          <g
            key={bar.label}
            transform={
              bar.highlight
                ? `translate(${x + barWidth / 2}, ${510}) scale(${pulse}) translate(${-(x + barWidth / 2)}, ${-510})`
                : undefined
            }
          >
            <rect
              x={x}
              y={y}
              width={barWidth}
              height={h}
              rx={22}
              fill={fill}
            />
            {bar.highlight && (
              <rect
                x={x + 6}
                y={y + 6}
                width={barWidth - 12}
                height={Math.max(0, h - 12)}
                rx={16}
                fill="none"
                stroke="rgba(255,255,255,0.45)"
                strokeWidth={3}
              />
            )}
            <text
              x={x + barWidth / 2}
              y={y - 18}
              textAnchor="middle"
              fontFamily={FONT_FAMILY}
              fontSize={bar.highlight ? 38 : 30}
              fontWeight={800}
              fill={bar.highlight ? spec.accentColor : "#334155"}
            >
              {shownValue}
              {bar.unit}
            </text>
            <text
              x={x + barWidth / 2}
              y={562}
              textAnchor="middle"
              fontFamily={FONT_FAMILY}
              fontSize={28}
              fontWeight={700}
              fill="#1E2430"
            >
              {bar.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

const LineChartView: React.FC<{
  spec: ShotChartSpec;
  shotFrame: number;
  fps: number;
}> = ({ spec, shotFrame, fps }) => {
  const progress = interpolate(shotFrame, [0, Math.max(18, fps * 1.0)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const left = 72;
  const right = 804;
  const top = 70;
  const bottom = 490;
  const stepX = (right - left) / Math.max(1, spec.linePoints.length - 1);

  const coords = spec.linePoints.map((pt, idx) => ({
    ...pt,
    x: left + idx * stepX,
    y: bottom - (pt.value / 100) * (bottom - top),
  }));

  const pathD = coords
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const areaD = `${pathD} L ${coords[coords.length - 1]!.x.toFixed(1)} ${bottom} L ${coords[0]!.x.toFixed(1)} ${bottom} Z`;
  const totalPathLen = 1200;
  const dashOffset = totalPathLen * (1 - progress);
  const lastPt = coords[coords.length - 1]!;

  return (
    <svg width={860} height={600} viewBox="0 0 860 600" style={{ overflow: "visible" }}>
      <defs>
        <linearGradient id="lineAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={spec.accentColor} stopOpacity={0.28} />
          <stop offset="100%" stopColor={spec.accentColor} stopOpacity={0.02} />
        </linearGradient>
      </defs>

      {[20, 40, 60, 80, 100].map((tick) => {
        const y = bottom - (tick / 100) * (bottom - top);
        return (
          <g key={tick}>
            <line x1={left} y1={y} x2={right} y2={y} stroke="#E2E8F0" strokeWidth={2} strokeDasharray="8 8" />
            <text x={left - 18} y={y + 8} textAnchor="end" fontFamily={FONT_FAMILY} fontSize={22} fontWeight={600} fill="#64748B">
              {tick}%
            </text>
          </g>
        );
      })}
      <line x1={left} y1={bottom} x2={right} y2={bottom} stroke="#94A3B8" strokeWidth={3} />

      <path d={areaD} fill="url(#lineAreaGrad)" opacity={progress} />
      <path
        d={pathD}
        fill="none"
        stroke={spec.accentColor}
        strokeWidth={10}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={totalPathLen}
        strokeDashoffset={dashOffset}
      />

      {coords.map((pt, idx) => {
        const nodeScale = spring({
          frame: Math.max(0, shotFrame - idx * 5),
          fps,
          config: { damping: 12, stiffness: 150 },
        });
        const isLast = idx === coords.length - 1;
        return (
          <g key={pt.label}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r={(isLast ? 18 : 13) * nodeScale}
              fill="#FFFFFF"
              stroke={spec.accentColor}
              strokeWidth={isLast ? 7 : 5}
            />
            <text
              x={pt.x}
              y={pt.y - 28}
              textAnchor="middle"
              fontFamily={FONT_FAMILY}
              fontSize={isLast ? 34 : 26}
              fontWeight={800}
              fill={isLast ? spec.accentColor : "#1E2430"}
              opacity={nodeScale}
            >
              {pt.value}%
            </text>
            <text
              x={pt.x}
              y={548}
              textAnchor="middle"
              fontFamily={FONT_FAMILY}
              fontSize={24}
              fontWeight={700}
              fill="#475569"
            >
              {pt.label}
            </text>
          </g>
        );
      })}

      {spec.action === "callout" && progress > 0.7 && (
        <g opacity={interpolate(progress, [0.7, 1], [0, 1])}>
          <rect x={lastPt.x - 165} y={lastPt.y - 102} width={170} height={46} rx={12} fill={spec.accentColor} />
          <text
            x={lastPt.x - 80}
            y={lastPt.y - 72}
            textAnchor="middle"
            fontFamily={FONT_FAMILY}
            fontSize={22}
            fontWeight={800}
            fill="#FFFFFF"
          >
            Đỉnh tập trung!
          </text>
        </g>
      )}
    </svg>
  );
};

const DonutChartView: React.FC<{
  spec: ShotChartSpec;
  shotFrame: number;
  fps: number;
}> = ({ spec, shotFrame, fps }) => {
  const sweep = spring({
    frame: shotFrame,
    fps,
    config: { damping: 16, stiffness: 90 },
  });

  const cx = 430;
  const cy = 240;
  const radius = 175;
  const circumference = 2 * Math.PI * radius;
  let accumulated = 0;
  const primarySegment = spec.donutSegments[0]!;
  const shownPct = Math.round(primarySegment.value * Math.min(1, sweep));

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 34 }}>
      <svg width={860} height={470} viewBox="0 0 860 470">
        <circle cx={cx} cy={cy} r={radius} fill="none" stroke="#F1F5F9" strokeWidth={58} />
        {spec.donutSegments.map((seg) => {
          const fraction = (seg.value / 100) * sweep;
          const dashLen = Math.max(0, circumference * fraction - 4);
          const offset = -circumference * accumulated;
          accumulated += fraction;
          return (
            <circle
              key={seg.label}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={58}
              strokeDasharray={`${dashLen} ${circumference}`}
              strokeDashoffset={offset}
              transform={`rotate(-90 ${cx} ${cy})`}
              strokeLinecap="butt"
            />
          );
        })}
        <text
          x={cx}
          y={cy + 14}
          textAnchor="middle"
          fontFamily={FONT_FAMILY}
          fontSize={92}
          fontWeight={800}
          fill="#1E2430"
        >
          {shownPct}%
        </text>
        <text
          x={cx}
          y={cy + 62}
          textAnchor="middle"
          fontFamily={FONT_FAMILY}
          fontSize={26}
          fontWeight={700}
          fill="#64748B"
        >
          {primarySegment.label}
        </text>
      </svg>

      <div style={{ display: "flex", gap: 22, justifyContent: "center", flexWrap: "wrap" }}>
        {spec.donutSegments.map((seg) => (
          <div
            key={seg.label}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              background: "#F8FAFC",
              border: "2px solid #E2E8F0",
              borderRadius: 16,
              padding: "14px 22px",
            }}
          >
            <div style={{ width: 20, height: 20, borderRadius: 6, background: seg.color }} />
            <span style={{ fontFamily: FONT_FAMILY, fontSize: 25, fontWeight: 700, color: "#1E2430" }}>
              {seg.label}: {seg.value}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

const KpiCardView: React.FC<{
  spec: ShotChartSpec;
  shotFrame: number;
  fps: number;
}> = ({ spec, shotFrame, fps }) => {
  const pop = spring({
    frame: shotFrame,
    fps,
    config: { damping: 14, stiffness: 120 },
  });
  const countProgress = interpolate(shotFrame, [0, Math.max(15, fps * 0.85)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const shownNum = Math.round(spec.kpi.primaryValue * countProgress);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 32,
        width: "100%",
        padding: "18px 10px",
      }}
    >
      <div
        style={{
          transform: `scale(${0.86 + 0.14 * pop})`,
          width: "100%",
          borderRadius: 34,
          background: `linear-gradient(135deg, ${spec.accentColor} 0%, #1E2430 100%)`,
          padding: "58px 44px",
          color: "#FFFFFF",
          textAlign: "center",
          boxShadow: "0 24px 50px rgba(30, 36, 48, 0.18)",
        }}
      >
        <div
          style={{
            fontFamily: FONT_FAMILY,
            fontSize: 28,
            fontWeight: 700,
            letterSpacing: "0.08em",
            opacity: 0.86,
            textTransform: "uppercase",
            marginBottom: 14,
          }}
        >
          {spec.kpi.primaryLabel}
        </div>
        <div
          style={{
            fontFamily: FONT_FAMILY,
            fontSize: 156,
            fontWeight: 800,
            lineHeight: 1.05,
            letterSpacing: "-0.03em",
          }}
        >
          {spec.kpi.primaryPrefix}
          {shownNum}
          {spec.kpi.primarySuffix}
        </div>
        <div
          style={{
            display: "inline-block",
            marginTop: 22,
            padding: "10px 26px",
            borderRadius: 14,
            background: "rgba(255,255,255,0.18)",
            fontFamily: FONT_FAMILY,
            fontSize: 28,
            fontWeight: 700,
          }}
        >
          {spec.kpi.trendText}
        </div>
      </div>

      <div style={{ display: "flex", gap: 24, width: "100%" }}>
        {spec.kpi.subMetrics.map((m, idx) => {
          const cardPop = spring({
            frame: Math.max(0, shotFrame - 8 - idx * 5),
            fps,
            config: { damping: 14, stiffness: 120 },
          });
          return (
            <div
              key={m.label}
              style={{
                flex: 1,
                transform: `translateY(${(1 - cardPop) * 30}px)`,
                opacity: cardPop,
                background: "#F8FAFC",
                border: "2.5px solid #E2E8F0",
                borderRadius: 24,
                padding: "28px 26px",
                textAlign: "center",
              }}
            >
              <div style={{ fontFamily: FONT_FAMILY, fontSize: 24, fontWeight: 600, color: "#64748B" }}>
                {m.label}
              </div>
              <div
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: 48,
                  fontWeight: 800,
                  color: "#1E2430",
                  marginTop: 10,
                }}
              >
                {m.value}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const ComparisonSplitView: React.FC<{
  spec: ShotChartSpec;
  shotFrame: number;
  fps: number;
}> = ({ spec, shotFrame, fps }) => {
  const leftSlide = spring({
    frame: shotFrame,
    fps,
    config: { damping: 15, stiffness: 120 },
  });
  const rightSlide = spring({
    frame: Math.max(0, shotFrame - 6),
    fps,
    config: { damping: 15, stiffness: 120 },
  });

  const sides = [
    { side: spec.comparison.left, anim: leftSlide, dir: -1 },
    { side: spec.comparison.right, anim: rightSlide, dir: 1 },
  ];

  return (
    <div style={{ display: "flex", gap: 24, width: "100%", height: 540, alignItems: "stretch" }}>
      {sides.map(({ side, anim, dir }) => (
        <div
          key={side.title}
          style={{
            flex: 1,
            transform: `translateX(${(1 - anim) * 44 * dir}px)`,
            opacity: anim,
            borderRadius: 30,
            padding: "42px 30px",
            background: side.positive ? "#ECFDF5" : "#FEF2F2",
            border: `3.5px solid ${side.positive ? "#16A34A" : "#DC2626"}`,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div
              style={{
                display: "inline-block",
                padding: "8px 18px",
                borderRadius: 12,
                background: side.positive ? "#16A34A" : "#DC2626",
                color: "#FFFFFF",
                fontFamily: FONT_FAMILY,
                fontSize: 22,
                fontWeight: 800,
                marginBottom: 20,
              }}
            >
              {side.positive ? "KHUYÊN DÙNG" : "HẠN CHẾ"}
            </div>
            <div
              style={{
                fontFamily: FONT_FAMILY,
                fontSize: 34,
                fontWeight: 800,
                color: "#1E2430",
                lineHeight: 1.25,
              }}
            >
              {side.title}
            </div>
          </div>

          <div
            style={{
              fontFamily: FONT_FAMILY,
              fontSize: 96,
              fontWeight: 800,
              color: side.positive ? "#15803D" : "#B91C1C",
              letterSpacing: "-0.02em",
            }}
          >
            {side.metric}
          </div>

          <div
            style={{
              fontFamily: FONT_FAMILY,
              fontSize: 25,
              fontWeight: 600,
              color: "#334155",
              lineHeight: 1.4,
            }}
          >
            {side.caption}
          </div>
        </div>
      ))}
    </div>
  );
};

export const MotionGraphicComposition: React.FC<MotionGraphicProps> = ({
  wordsJson,
  palette,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const shots = wordsJson.shots;
  const activeShotIdx = Math.max(
    0,
    shots.findIndex((s) => frame >= s.startFrame && frame < s.endFrame),
  );
  const activeShot = shots[activeShotIdx] ?? shots[shots.length - 1];

  if (!activeShot) {
    return (
      <AbsoluteFill style={{ backgroundColor: "#FFF8F0", justifyContent: "center", alignItems: "center" }}>
        <div style={{ fontFamily: FONT_FAMILY, fontSize: 48, fontWeight: 700, color: "#1E2430" }}>
          Méo Cam Motion Graphic
        </div>
      </AbsoluteFill>
    );
  }

  const shotFrame = Math.max(0, frame - activeShot.startFrame);
  const spec = deriveShotChartSpec(activeShot, wordsJson.lines, palette);
  const caption = layoutRemotionCaptionForFrame(wordsJson, frame, fps);

  const cardEnter = spring({
    frame: shotFrame,
    fps,
    config: { damping: 16, stiffness: 115 },
  });

  const targetZoom =
    activeShot.camera === "closeup" ? 1.055 : activeShot.camera === "medium" ? 1.028 : 1.0;
  const cameraScale = interpolate(shotFrame, [0, Math.max(15, fps * 0.9)], [1.0, targetZoom], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const hasSfx = Boolean(
    (activeShot.sfx && activeShot.sfx.length > 0) ||
      (activeShot.events && activeShot.events.some((ev) => ev.type === "sfx")),
  );
  const sfxRingProgress = interpolate(shotFrame, [0, 18], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const captionHighlight = palette?.caption?.highlightColor ?? spec.accentColor;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#FFF8F0",
        backgroundImage: "radial-gradient(#E5D8C8 2px, transparent 2px)",
        backgroundSize: "34px 34px",
        fontFamily: FONT_FAMILY,
        color: "#1E2430",
        overflow: "hidden",
      }}
    >
      {/* Top Studio Header Bar */}
      <div
        style={{
          position: "absolute",
          top: 72,
          left: 64,
          right: 64,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 18,
              height: 54,
              borderRadius: 9,
              background: spec.accentColor,
            }}
          />
          <div>
            <div
              style={{
                fontSize: 22,
                fontWeight: 800,
                letterSpacing: "0.1em",
                color: spec.accentColor,
              }}
            >
              {spec.eyebrow}
            </div>
            <div style={{ fontSize: 26, fontWeight: 700, color: "#475569", marginTop: 2 }}>
              Méo Cam Studio · Cảnh {String(activeShotIdx + 1).padStart(2, "0")}/
              {String(shots.length).padStart(2, "0")}
            </div>
          </div>
        </div>

        {spec.hostActor && <HostBadge actor={spec.hostActor} />}
      </div>

      {/* Shot Segmented Progress Bar */}
      <div
        style={{
          position: "absolute",
          top: 172,
          left: 64,
          right: 64,
          display: "flex",
          gap: 10,
        }}
      >
        {shots.map((shot, idx) => {
          const fillPct =
            idx < activeShotIdx
              ? 100
              : idx > activeShotIdx
                ? 0
                : Math.min(
                    100,
                    Math.max(
                      6,
                      ((frame - shot.startFrame) / Math.max(1, shot.endFrame - shot.startFrame)) *
                        100,
                    ),
                  );
          return (
            <div
              key={shot.id}
              style={{
                flex: 1,
                height: 10,
                borderRadius: 6,
                background: "#E7DDD0",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${fillPct}%`,
                  height: "100%",
                  background: spec.accentColor,
                  borderRadius: 6,
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Main Chart Card Stage (strictly bounded y: 224..1450 so captions never overlap) */}
      <div
        style={{
          position: "absolute",
          top: 224,
          left: 64,
          right: 64,
          height: 1210,
          transform: `scale(${cameraScale * (0.94 + 0.06 * cardEnter)}) translateY(${(1 - cardEnter) * 32}px)`,
          opacity: cardEnter,
          background: "#FFFFFF",
          borderRadius: 42,
          border: "3px solid #EAE0D5",
          boxShadow: "0 26px 64px rgba(30, 36, 48, 0.09)",
          padding: "54px 46px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        {/* Card Headline */}
        <div>
          <h1
            style={{
              margin: 0,
              fontSize: 54,
              fontWeight: 800,
              lineHeight: 1.18,
              color: "#1E2430",
              letterSpacing: "-0.02em",
            }}
          >
            {spec.headline}
          </h1>
          <div
            style={{
              marginTop: 18,
              width: 120,
              height: 8,
              borderRadius: 4,
              background: spec.accentColor,
            }}
          />
        </div>

        {/* Animated Chart Visualization */}
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            position: "relative",
          }}
        >
          {spec.scene === "bar_chart" && (
            <BarChartView spec={spec} shotFrame={shotFrame} fps={fps} />
          )}
          {spec.scene === "line_chart" && (
            <LineChartView spec={spec} shotFrame={shotFrame} fps={fps} />
          )}
          {spec.scene === "donut_chart" && (
            <DonutChartView spec={spec} shotFrame={shotFrame} fps={fps} />
          )}
          {spec.scene === "kpi_card" && (
            <KpiCardView spec={spec} shotFrame={shotFrame} fps={fps} />
          )}
          {spec.scene === "comparison_split" && (
            <ComparisonSplitView spec={spec} shotFrame={shotFrame} fps={fps} />
          )}

          {/* Subtle SFX shockwave ring when shot triggers ding/pop/whoosh/buzz */}
          {hasSfx && sfxRingProgress < 1 && (
            <div
              style={{
                position: "absolute",
                top: 12,
                right: 12,
                width: 48,
                height: 48,
                borderRadius: "50%",
                border: `5px solid ${spec.accentColor}`,
                transform: `scale(${0.6 + sfxRingProgress * 1.9})`,
                opacity: 1 - sfxRingProgress,
                pointerEvents: "none",
              }}
            />
          )}
        </div>

        {/* Footer Caption Summary Tag */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: 20,
            borderTop: "2px solid #F1F5F9",
            fontSize: 24,
            fontWeight: 600,
            color: "#64748B",
          }}
        >
          <span>Nguồn: Kịch bản Méo Cam Studio</span>
          <span style={{ color: spec.accentColor, fontWeight: 700 }}>
            {spec.scene.replace("_", " ").toUpperCase()}
          </span>
        </div>
      </div>

      {/* Bottom Safe-Area Vietnamese Word-by-Word Caption Band (y: 1500..1800) */}
      <div
        style={{
          position: "absolute",
          left: 56,
          right: 56,
          bottom: 126,
          minHeight: 210,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
        }}
      >
        {caption.active &&
          caption.rows.map((row, rowIdx) => (
            <div
              key={rowIdx}
              style={{
                display: "flex",
                flexWrap: "nowrap",
                justifyContent: "center",
                alignItems: "center",
                gap: 14,
                background: "rgba(30, 36, 48, 0.92)",
                padding: "14px 30px",
                borderRadius: 22,
                boxShadow: "0 10px 28px rgba(15, 23, 42, 0.22)",
              }}
            >
              {row.map((word) => (
                <span
                  key={word.wordIndex}
                  style={{
                    fontFamily: FONT_FAMILY,
                    fontSize: 48,
                    fontWeight: 800,
                    lineHeight: 1.2,
                    color: word.isActive ? "#FFFFFF" : "#F8FAFC",
                    background: word.isActive ? captionHighlight : "transparent",
                    padding: word.isActive ? "2px 12px" : "2px 2px",
                    borderRadius: 12,
                    transform: word.isActive ? "scale(1.06)" : "scale(1)",
                    display: "inline-block",
                  }}
                >
                  {word.text}
                </span>
              ))}
            </div>
          ))}
      </div>
    </AbsoluteFill>
  );
};
