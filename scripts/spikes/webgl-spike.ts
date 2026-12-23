import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveLocalThreeAsset } from "../lib/webgl-assets.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..", "..");

function getArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1] ?? fallback;
  }
  return fallback;
}

const frameCount = Number.parseInt(getArg("--frames", "60"), 10);
const outDir = path.resolve(
  workspaceRoot,
  getArg("--out-dir", path.join(".tmp", "m0-spike", "frames")),
);

fs.mkdirSync(outDir, { recursive: true });

const threeBuildDir = path.join(workspaceRoot, "node_modules", "three", "build");
const threeModulePath = path.join(threeBuildDir, "three.module.js");
if (!fs.existsSync(threeModulePath)) {
  throw new Error(`Three.js module not found at ${threeModulePath}. Run pnpm install first.`);
}

const sceneHtml = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; width: 1080px; height: 1920px; overflow: hidden; background: #FFF7F0; }
    canvas { display: block; width: 1080px; height: 1920px; }
  </style>
</head>
<body>
  <canvas id="stage" width="1080" height="1920"></canvas>
  <script type="module">
    import * as THREE from "http://meocam.local/three.module.js";

    const canvas = document.getElementById("stage");
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance"
    });
    renderer.setPixelRatio(1);
    renderer.setSize(1080, 1920, false);

    const gl = renderer.getContext();
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const glVendor = debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    const glRenderer = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xfff4e6);

    const camera = new THREE.PerspectiveCamera(40, 1080 / 1920, 0.1, 100);
    camera.position.set(0, 1.4, 6.2);
    camera.lookAt(0, 1.0, 0);

    // Lightweight toon lighting (Section 3: keep rendering light for Intel UHD)
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.15);
    dirLight.position.set(3, 5, 4);
    scene.add(dirLight);
    scene.add(new THREE.AmbientLight(0xffffff, 0.65));

    // Layer 1 (background): warm room wall
    const backWall = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 14),
      new THREE.MeshToonMaterial({ color: 0xfde2c4 })
    );
    backWall.position.set(0, 2, -4);
    scene.add(backWall);

    // Layer 2 (midground): floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 12),
      new THREE.MeshToonMaterial({ color: 0xe6c39c })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    scene.add(floor);

    // Layer 3 (foreground): deterministic placeholder Méo Cam head + ears + face meshes attached to head
    const catGroup = new THREE.Group();
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 24, 24),
      new THREE.MeshToonMaterial({ color: 0xf26b1d })
    );
    head.position.set(0, 1.35, 0);
    catGroup.add(head);

    const earGeo = new THREE.ConeGeometry(0.32, 0.55, 4);
    const earMat = new THREE.MeshToonMaterial({ color: 0xd9560e });
    const leftEar = new THREE.Mesh(earGeo, earMat);
    leftEar.position.set(-0.55, 0.85, 0);
    leftEar.rotation.z = 0.28;
    head.add(leftEar);

    const rightEar = new THREE.Mesh(earGeo, earMat);
    rightEar.position.set(0.55, 0.85, 0);
    rightEar.rotation.z = -0.28;
    head.add(rightEar);

    const eyeGeo = new THREE.SphereGeometry(0.11, 16, 16);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1b1f27 });
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.32, 0.14, 0.86);
    head.add(leftEye);

    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.32, 0.14, 0.86);
    head.add(rightEye);

    scene.add(catGroup);

    // Deterministic pure frame render function (Section 2 & 10.4)
    window.__M0_INFO = { glVendor, glRenderer };
    window.renderFrame = async (f) => {
      const t = f / 30;
      catGroup.position.y = Math.abs(Math.sin(t * Math.PI * 2)) * 0.25;
      catGroup.rotation.y = Math.sin(t * Math.PI) * 0.25;
      renderer.render(scene, camera);
      gl.finish();
    };
    window.__M0_READY = true;
  </script>
</body>
</html>`;

const { chromium } = await import("playwright");

const browser = await chromium.launch({
  headless: true,
  args: [
    "--use-gl=angle",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
  ],
});

try {
  const context = await browser.newContext({
    viewport: { width: 1080, height: 1920 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  const pageErrors: string[] = [];
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      pageErrors.push(msg.text());
    }
  });

  // Security (Section 12): block all external network requests in render browser;
  // serve only index.html and whitelisted local Three.js build files.
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (url === "http://meocam.local/index.html") {
      await route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: sceneHtml });
      return;
    }
    const localAsset = resolveLocalThreeAsset(url, threeBuildDir);
    if (localAsset.allowed && localAsset.filePath && localAsset.contentType) {
      await route.fulfill({
        status: 200,
        contentType: localAsset.contentType,
        body: fs.readFileSync(localAsset.filePath, "utf8"),
      });
      return;
    }
    await route.abort();
  });

  await page.goto("http://meocam.local/index.html", { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);

  try {
    await page.waitForFunction(
      () => Boolean((window as unknown as { __M0_READY?: boolean }).__M0_READY),
      undefined,
      { timeout: 15000 },
    );
  } catch (err) {
    throw new Error(
      `Scene failed to initialize (${(err as Error).message}). Page errors: ${pageErrors.join(" | ") || "none"}`,
    );
  }

  const info = await page.evaluate(() => {
    return (window as unknown as { __M0_INFO: { glVendor: string; glRenderer: string } }).__M0_INFO;
  });

  // Warmup frame
  await page.evaluate(async (f: number) => {
    await (window as unknown as { renderFrame: (frame: number) => Promise<void> }).renderFrame(f);
  }, 0);

  // Measure pure WebGL render speed + PNG capture speed
  let pureRenderMs = 0;
  const captureStart = performance.now();

  for (let f = 0; f < frameCount; f += 1) {
    const t0 = performance.now();
    await page.evaluate(async (frame: number) => {
      await (window as unknown as { renderFrame: (n: number) => Promise<void> }).renderFrame(frame);
    }, f);
    pureRenderMs += performance.now() - t0;

    const frameFile = path.join(outDir, `frame-${String(f + 1).padStart(6, "0")}.png`);
    await page.screenshot({ path: frameFile, type: "png" });
  }

  const totalCaptureMs = performance.now() - captureStart;

  // Determinism check: render frame 15 twice and verify identical bytes
  const targetDeterminismFrame = Math.min(15, Math.max(0, frameCount - 1));
  await page.evaluate(async (frame: number) => {
    await (window as unknown as { renderFrame: (n: number) => Promise<void> }).renderFrame(frame);
  }, targetDeterminismFrame);
  const firstBuf = await page.screenshot({ type: "png" });

  await page.evaluate(async (frame: number) => {
    await (window as unknown as { renderFrame: (n: number) => Promise<void> }).renderFrame(frame);
  }, targetDeterminismFrame);
  const secondBuf = await page.screenshot({ type: "png" });

  const hashA = crypto.createHash("sha256").update(firstBuf).digest("hex");
  const hashB = crypto.createHash("sha256").update(secondBuf).digest("hex");
  const deterministicMatch = hashA === hashB;

  const isSoftwareRenderer = /swiftshader|llvmpipe|software|microsoft basic render/i.test(
    `${info.glVendor} ${info.glRenderer}`,
  );

  const summary = {
    ok: deterministicMatch && frameCount > 0,
    frameCount,
    resolution: "1080x1920",
    glVendor: info.glVendor,
    glRenderer: info.glRenderer,
    usesHardwareGpu: !isSoftwareRenderer,
    pureRenderFps: Number(((frameCount / pureRenderMs) * 1000).toFixed(2)),
    captureFps: Number(((frameCount / totalCaptureMs) * 1000).toFixed(2)),
    totalCaptureSec: Number((totalCaptureMs / 1000).toFixed(2)),
    deterministicFrameCheck: {
      frame: targetDeterminismFrame,
      match: deterministicMatch,
      sha256: hashA,
    },
    outDir,
  };

  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  if (!summary.ok) {
    process.exitCode = 2;
  }
} finally {
  await browser.close();
}
