import React from "react";
import { Composition } from "remotion";
import { MotionGraphicComposition } from "./MotionGraphicComposition";
import type { MotionGraphicProps } from "./chart-data";

const DEFAULT_PROPS: MotionGraphicProps = {
  width: 1080,
  height: 1920,
  fps: 30,
  skillId: "motion-graphic",
  channelId: "meo-cam",
  palette: {
    primary: "#F26B1D",
    secondary: "#2563EB",
    background: "#FFF8F0",
  },
  wordsJson: {
    fps: 30,
    totalDurationSec: 4,
    totalFrames: 120,
    shots: [
      {
        id: "s1",
        title: "Ngủ đủ 8 giờ tăng 35% hiệu suất",
        scene: "kpi_card",
        camera: "wide",
        actors: [
          { id: "chart", slot: "center", action: "countup", emotion: "surprised" },
          { id: "meo", slot: "top", action: "intro", emotion: "happy" },
        ],
        startSec: 0,
        endSec: 4,
        startFrame: 0,
        endFrame: 120,
      },
    ],
    lines: [],
  },
};

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="MotionGraphicVideo"
      component={MotionGraphicComposition}
      durationInFrames={120}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={DEFAULT_PROPS}
      calculateMetadata={({ props }) => {
        const safeFps = Math.max(1, props.fps || props.wordsJson?.fps || 30);
        const safeFrames = Math.max(1, props.wordsJson?.totalFrames || 120);
        return {
          width: props.width || 1080,
          height: props.height || 1920,
          fps: safeFps,
          durationInFrames: safeFrames,
        };
      }}
    />
  );
};
