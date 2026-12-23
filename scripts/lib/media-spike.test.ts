import { describe, expect, it } from "vitest";
import {
  buildFfmpegEncodeArgs,
  parseFrameRate,
  validateFfprobeOutput,
  type FfprobeOutput,
} from "./media-spike.ts";

describe("media-spike helpers", () => {
  it("parses rational and decimal frame rates", () => {
    expect(parseFrameRate("30/1")).toBe(30);
    expect(parseFrameRate("30000/1001")).toBeCloseTo(29.97, 2);
    expect(parseFrameRate("60")).toBe(60);
    expect(parseFrameRate("30/0")).toBeNull();
    expect(parseFrameRate(undefined)).toBeNull();
  });

  it("builds FFmpeg encode arguments as a safe array with expected codecs", () => {
    const args = buildFfmpegEncodeArgs({
      framePattern: "C:\\my folder\\frame-%06d.png",
      audioPath: "C:\\my folder\\voice.wav",
      outputPath: "C:\\my folder\\out.mp4",
      fps: 30,
      durationSec: 2,
    });
    expect(args).toContain("libx264");
    expect(args).toContain("yuv420p");
    expect(args).toContain("aac");
    expect(args).toContain("48000");
    expect(args[args.length - 1]).toBe("C:\\my folder\\out.mp4");
  });

  it("adds -stream_loop -1 before frame input when loopFrames is true", () => {
    const args = buildFfmpegEncodeArgs({
      framePattern: "frame-%06d.png",
      audioPath: "voice.wav",
      outputPath: "out.mp4",
      fps: 30,
      durationSec: 4.2,
      loopFrames: true,
    });
    expect(args.slice(0, 5)).toEqual(["-y", "-stream_loop", "-1", "-framerate", "30"]);
  });

  it("validates compliant 1080x1920 30fps H.264/AAC ffprobe output", () => {
    const validProbe: FfprobeOutput = {
      streams: [
        {
          codec_type: "video",
          codec_name: "h264",
          pix_fmt: "yuv420p",
          width: 1080,
          height: 1920,
          avg_frame_rate: "30/1",
          nb_frames: "60",
          duration: "2.0000",
        },
        {
          codec_type: "audio",
          codec_name: "aac",
          sample_rate: "48000",
          channels: 2,
          duration: "2.0100",
        },
      ],
    };

    const result = validateFfprobeOutput(validProbe, {
      width: 1080,
      height: 1920,
      fps: 30,
      minFrames: 59,
      maxAvDriftSec: 0.04,
    });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.avDriftSec).toBe(0.01);
  });

  it("reports missing audio, wrong pixel format, and excessive A/V drift", () => {
    const badProbe: FfprobeOutput = {
      streams: [
        {
          codec_type: "video",
          codec_name: "h264",
          pix_fmt: "yuv444p",
          width: 1280,
          height: 720,
          avg_frame_rate: "24/1",
          nb_frames: "10",
          duration: "2.0",
        },
      ],
    };

    const result = validateFfprobeOutput(badProbe, {
      width: 1080,
      height: 1920,
      fps: 30,
      minFrames: 59,
      maxAvDriftSec: 0.04,
    });

    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(4);
  });
});
