/**
 * Builds the self-contained HTML page rendered inside headless Playwright Chromium
 * to produce a high-resolution Character Sheet PNG (angles × emotions + full-body,
 * blink, and talking mouth verification strip) along with Section 7 geometry checks.
 */
export function buildCharacterSheetHtml(): string {
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Méo Cam Studio — Character Sheet</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 2048px;
      height: 1720px;
      overflow: hidden;
      background: #EEF0F3;
      font-family: "Segoe UI", "Be Vietnam Pro", system-ui, -apple-system, sans-serif;
    }
    canvas#sheet {
      display: block;
      width: 2048px;
      height: 1720px;
    }
  </style>
  <script type="importmap">
    {
      "imports": {
        "three": "http://meocam.local/three.module.js"
      }
    }
  </script>
</head>
<body>
  <canvas id="sheet" width="2048" height="1720"></canvas>
  <script type="module">
    import * as THREE from "three";
    import { RoomEnvironment } from "http://meocam.local/three-addons/RoomEnvironment.js";
    import {
      ANGLE_PRESETS,
      EMOTION_LABELS_VI,
      EMOTION_LIST,
      getCharacterPreset,
    } from "http://meocam.local/shared-scene/character-presets.mjs";
    import { createCharacterRig } from "http://meocam.local/shared-scene/character-rig.mjs";
    import { setupStudioLighting } from "http://meocam.local/shared-scene/studio-lighting.mjs";

    const SHEET_W = 2048;
    const SHEET_H = 1720;
    const RENDER_SIZE = 512;

    const sheetCanvas = document.getElementById("sheet");
    const ctx = sheetCanvas.getContext("2d");

    // Offscreen WebGL renderer (software WebGL safe, hardware GPU accelerated on Windows)
    const glCanvas = document.createElement("canvas");
    glCanvas.width = RENDER_SIZE;
    glCanvas.height = RENDER_SIZE;

    const probeGl = document.createElement("canvas").getContext("webgl2");
    let glVendor = "unknown";
    let glRenderer = "unknown";
    let isSoftwareGl = false;
    if (probeGl) {
      const ext = probeGl.getExtension("WEBGL_debug_renderer_info");
      glVendor = String(probeGl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : probeGl.VENDOR));
      glRenderer = String(probeGl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : probeGl.RENDERER));
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(glRenderer);
      probeGl.getExtension("WEBGL_lose_context")?.loseContext();
    }

    const renderer = new THREE.WebGLRenderer({
      canvas: glCanvas,
      antialias: !isSoftwareGl,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(1);
    renderer.setSize(RENDER_SIZE, RENDER_SIZE, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf8f9fc);

    // Subtle studio floor plane for grounded shadows
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xeef1f6,
      roughness: 0.92,
      metalness: 0.0,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.001;
    floor.receiveShadow = true;
    scene.add(floor);

    setupStudioLighting(scene, renderer, {
      RoomEnvironment,
      enableShadows: !isSoftwareGl,
      environmentIntensity: 0.42,
    });

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40);

    function positionCameraForBust(yawRad, species) {
      const targetY = species === "bunny" ? 1.70 : 1.60;
      const dist = species === "bunny" ? 3.35 : 2.85;
      camera.fov = 30;
      camera.aspect = 1;
      camera.updateProjectionMatrix();
      camera.position.set(
        Math.sin(yawRad) * dist,
        targetY + 0.04,
        Math.cos(yawRad) * dist,
      );
      camera.lookAt(0, targetY, 0);
      camera.updateMatrixWorld(true);
    }

    function positionCameraForFullBody(yawRad, species) {
      const targetY = species === "bunny" ? 1.18 : 1.08;
      const dist = species === "bunny" ? 5.15 : 4.65;
      camera.fov = 32;
      camera.aspect = 1;
      camera.updateProjectionMatrix();
      camera.position.set(
        Math.sin(yawRad) * dist,
        targetY + 0.12,
        Math.cos(yawRad) * dist,
      );
      camera.lookAt(0, targetY, 0);
      camera.updateMatrixWorld(true);
    }

    function drawRoundedRect(c, x, y, w, h, r) {
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    }

    function drawCard(x, y, w, h, title, badgeOk) {
      ctx.save();
      drawRoundedRect(ctx, x, y, w, h, 10);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = badgeOk ? "#D5DAE2" : "#B4232F";
      ctx.stroke();

      // Clip image area inside card
      const pad = 8;
      const footerH = 42;
      const imgAreaW = w - pad * 2;
      const imgAreaH = h - pad - footerH;
      const drawSize = Math.min(imgAreaW, imgAreaH);
      const drawX = x + (w - drawSize) / 2;
      const drawY = y + pad + (imgAreaH - drawSize) / 2;

      ctx.drawImage(glCanvas, 0, 0, RENDER_SIZE, RENDER_SIZE, drawX, drawY, drawSize, drawSize);

      // Footer divider + label
      ctx.fillStyle = "#F6F7FA";
      ctx.fillRect(x + 2, y + h - footerH, w - 4, footerH - 2);
      ctx.fillStyle = "#1B1F27";
      ctx.font = "600 17px 'Segoe UI', system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText(title, x + 14, y + h - footerH / 2);

      // Compact pass/fail tag on right
      const tagText = badgeOk ? "OK" : "CHECK";
      ctx.font = "700 13px 'Segoe UI', system-ui, sans-serif";
      const tw = ctx.measureText(tagText).width + 16;
      drawRoundedRect(ctx, x + w - tw - 12, y + h - footerH / 2 - 11, tw, 22, 5);
      ctx.fillStyle = badgeOk ? "#E3F6F3" : "#FDE8EA";
      ctx.fill();
      ctx.fillStyle = badgeOk ? "#0F766E" : "#B4232F";
      ctx.fillText(tagText, x + w - tw - 4, y + h - footerH / 2 + 1);
      ctx.restore();
    }

    window.renderCharacterSheet = async (characterId) => {
      const preset = getCharacterPreset(characterId);
      const rig = createCharacterRig(characterId);
      scene.add(rig.root);

      const gl = renderer.getContext();

      // Clear background
      ctx.fillStyle = "#EEF0F3";
      ctx.fillRect(0, 0, SHEET_W, SHEET_H);

      // Top Header Banner
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, SHEET_W, 108);
      ctx.fillStyle = "#F26B1D";
      ctx.fillRect(0, 0, SHEET_W, 6);
      ctx.fillStyle = "#D8DCE3";
      ctx.fillRect(0, 107, SHEET_W, 1);

      ctx.fillStyle = "#1B1F27";
      ctx.font = "700 32px 'Segoe UI', system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText(
        "Méo Cam Studio — Bảng duyệt nhân vật: " + preset.displayName + " (" + preset.id + ")",
        36,
        44,
      );
      ctx.fillStyle = "#596070";
      ctx.font = "400 18px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText(
        preset.subtitleVi + "  |  3 góc máy cho phép × 5 cảm xúc + Kiểm tra toàn thân, chớp mắt & khẩu hình nói",
        36,
        80,
      );

      const cells = [];
      const angles = preset.allowedAngles;

      // Grid geometry: 3 rows × 5 columns
      const marginX = 36;
      const startY = 128;
      const gapX = 18;
      const gapY = 18;
      const cols = EMOTION_LIST.length;
      const cardW = Math.floor((SHEET_W - marginX * 2 - gapX * (cols - 1)) / cols);
      const cardH = 366;

      for (let r = 0; r < angles.length; r += 1) {
        const angleId = angles[r];
        const angleCfg = ANGLE_PRESETS[angleId];
        for (let c = 0; c < cols; c += 1) {
          const emotion = EMOTION_LIST[c];
          rig.setPose({ emotion, action: "idle", timeSec: 0, blink: 0, mouthOpen: 0 });
          positionCameraForBust(angleCfg.cameraYawRad, preset.species);
          renderer.render(scene, camera);
          gl.finish();

          const inspection = rig.inspectGeometry(camera);
          const x = marginX + c * (cardW + gapX);
          const y = startY + r * (cardH + gapY);
          const label = angleCfg.labelVi.split(" (")[0] + " · " + EMOTION_LABELS_VI[emotion];
          drawCard(x, y, cardW, cardH, label, inspection.ok);

          cells.push({
            kind: "grid",
            angle: angleId,
            emotion,
            inspection,
          });
        }
      }

      // Bottom strip: 4 verification panels (Full body, Blink, Mouth 0.55, Mouth 0.90 3/4)
      const stripY = startY + angles.length * (cardH + gapY) + 12;
      const stripCount = 4;
      const stripGap = 20;
      const stripW = Math.floor((SHEET_W - marginX * 2 - stripGap * (stripCount - 1)) / stripCount);
      const stripH = 412;

      const stripSpecs = [
        {
          id: "full-body",
          label: "Toàn thân · Chính diện (chân chạm đất y=0)",
          mode: "full",
          yaw: 0,
          pose: { emotion: "happy", action: "idle", timeSec: 0, blink: 0, mouthOpen: 0 },
        },
        {
          id: "blink-closed",
          label: "Chớp mắt kín (blink = 1.0)",
          mode: "bust",
          yaw: 0,
          pose: { emotion: "calm", action: "idle", timeSec: 0, blink: 1.0, mouthOpen: 0 },
        },
        {
          id: "mouth-talk-front",
          label: "Khẩu hình nói · Chính diện (mouth = 0.55)",
          mode: "bust",
          yaw: 0,
          pose: { emotion: "calm", action: "talk", timeSec: 0.4, blink: 0, mouthOpen: 0.55 },
        },
        {
          id: "mouth-talk-3q",
          label: "Khẩu hình nói · Góc 3/4 (mouth = 0.90)",
          mode: "bust",
          yaw: ANGLE_PRESETS["three-quarter-left"].cameraYawRad,
          pose: { emotion: "happy", action: "talk", timeSec: 0.2, blink: 0, mouthOpen: 0.90 },
        },
      ];

      const stripResults = [];
      for (let i = 0; i < stripSpecs.length; i += 1) {
        const spec = stripSpecs[i];
        rig.setPose(spec.pose);
        if (spec.mode === "full") {
          positionCameraForFullBody(spec.yaw, preset.species);
        } else {
          positionCameraForBust(spec.yaw, preset.species);
        }
        renderer.render(scene, camera);
        gl.finish();

        const inspection = rig.inspectGeometry(camera);
        const groundedOk = spec.mode !== "full" || Math.abs(inspection.groundOffsetY) <= 0.015;
        const ok = inspection.ok && groundedOk;
        const x = marginX + i * (stripW + stripGap);
        drawCard(x, stripY, stripW, stripH, spec.label, ok);

        stripResults.push({
          kind: "strip",
          id: spec.id,
          ok,
          groundedOk,
          inspection,
        });
      }

      // Determinism check: render (front, happy) twice on glCanvas and compare dataURLs
      rig.setPose({ emotion: "happy", action: "idle", timeSec: 0, blink: 0, mouthOpen: 0 });
      positionCameraForBust(0, preset.species);
      renderer.render(scene, camera);
      gl.finish();
      const detA = glCanvas.toDataURL("image/png");

      rig.setPose({ emotion: "happy", action: "idle", timeSec: 0, blink: 0, mouthOpen: 0 });
      positionCameraForBust(0, preset.species);
      renderer.render(scene, camera);
      gl.finish();
      const detB = glCanvas.toDataURL("image/png");
      const deterministicMatch = detA === detB;

      scene.remove(rig.root);
      rig.dispose();

      const allGridOk = cells.every((c) => c.inspection.ok);
      const allStripOk = stripResults.every((s) => s.ok);

      return {
        ok: allGridOk && allStripOk && deterministicMatch,
        characterId: preset.id,
        displayName: preset.displayName,
        glVendor,
        glRenderer,
        usesHardwareGpu: !isSoftwareGl,
        gridCount: cells.length,
        allGridOk,
        allStripOk,
        deterministicMatch,
        groundOffsetY: stripResults[0]?.inspection.groundOffsetY ?? null,
        cells,
        stripResults,
      };
    };

    window.__M3A_READY = true;
  </script>
</body>
</html>`;
}
