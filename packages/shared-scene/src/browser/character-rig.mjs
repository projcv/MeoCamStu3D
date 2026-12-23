import * as THREE from "three";
import { clamp } from "./easing.mjs";
import { getCharacterPreset } from "./character-presets.mjs";

const _vHead = new THREE.Vector3();
const _vCam = new THREE.Vector3();
const _vToCam = new THREE.Vector3();
const _vFeature = new THREE.Vector3();
const _vProj = new THREE.Vector3();

/**
 * Adds a crisp 2D-in-3D inverted-hull ink outline child mesh around a source mesh
 * so characters read cleanly like hand-drawn cartoons inside 3D environments.
 */
function addInkOutline(mesh, outlineMat, thickness = 1.036) {
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.scale.setScalar(thickness);
  outline.castShadow = false;
  outline.receiveShadow = false;
  outline.name = `${mesh.name || "mesh"}_outline`;
  mesh.add(outline);
  return outline;
}

/**
 * Draws the 2D cartoon face directly onto a 1024x512 (2:1 equirectangular, 1:1 pixel ratio
 * at equator) canvas texture mapped seamlessly onto the curved 3D head sphere.
 * Because eyes, eyelids, eyebrows, nose, blush, whiskers, and mouth are painted directly onto
 * the head skin texture (Section 7):
 * - ZERO bulging eyeballs at 3/4 angles
 * - ZERO eyelid z-fighting or poke-through when blinking (blink = 1.0)
 */
function drawFaceToCanvas(ctx, preset, state) {
  const W = 1024;
  const H = 512;
  const cx = 512; // Exact front center (+Z) when headMesh.rotation.y = -Math.PI / 2
  const c = preset.colors;

  const { emotion, blink, mouthOpen, lookX, lookY } = state;

  // 1. Clean cream/white face skin base
  ctx.fillStyle = c.skinBase;
  ctx.fillRect(0, 0, W, H);

  // Subtle soft cheek warmth gradient under chin
  const chinGrad = ctx.createLinearGradient(0, 320, 0, H);
  chinGrad.addColorStop(0, "rgba(0,0,0,0)");
  chinGrad.addColorStop(1, "rgba(180,150,130,0.09)");
  ctx.fillStyle = chinGrad;
  ctx.fillRect(0, 320, W, H - 320);

  // Subtle lower forehead shadow directly under beanie brim
  const brimGrad = ctx.createLinearGradient(0, 170, 0, 214);
  brimGrad.addColorStop(0, "rgba(180,100,40,0.14)");
  brimGrad.addColorStop(1, "rgba(180,100,40,0)");
  ctx.fillStyle = brimGrad;
  ctx.fillRect(cx - 210, 170, 420, 44);

  // 2. Soft rosy oval cheek blushes (below outer eyes)
  const blushAlpha =
    emotion === "happy" ? 0.72 : emotion === "scared" ? 0.25 : 0.52;
  ctx.save();
  ctx.fillStyle = c.blush;
  ctx.globalAlpha = blushAlpha;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + side * 74, 304, 21, 10, side * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 3. Whiskers (2 crisp dark ink strokes per cheek, matching reference image)
  ctx.save();
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = 4.2;
  ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    const startX = cx + side * 76;
    const endX = cx + side * 116;
    ctx.beginPath();
    ctx.moveTo(startX, 297);
    ctx.lineTo(endX, 292);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(startX, 309);
    ctx.lineTo(endX, 313);
    ctx.stroke();
  }
  ctx.restore();

  // 4. Eyes (large expressive round cartoon eyes with clean 2D blink — ZERO z-fighting!)
  const eyeOffsetX = 48;
  const eyeY = 266;
  const eyeR = emotion === "surprised" || emotion === "scared" ? 33 : 30;
  const pupilR =
    emotion === "surprised" ? 13 : emotion === "scared" ? 12 : 17;
  const gazeDx = clamp(lookX, -1, 1) * 7.5;
  const gazeDy = clamp(lookY, -1, 1) * 6.0;

  for (const side of [-1, 1]) {
    const ex = cx + side * eyeOffsetX;

    if (blink >= 0.82) {
      // Clean closed blink / sleep eyes: crisp curved ink arc + subtle outer lash, ZERO artifacts
      ctx.save();
      ctx.strokeStyle = c.ink;
      ctx.lineWidth = 6.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      if (emotion === "happy") {
        // Joyful upturned ^ ^ arc
        ctx.arc(ex, eyeY + 8, 22, Math.PI * 1.15, Math.PI * 1.85);
      } else {
        // Relaxed closed eyelid arc
        ctx.arc(ex, eyeY - 6, 23, Math.PI * 0.16, Math.PI * 0.84);
      }
      ctx.stroke();

      // Tiny outer corner eyelash tick
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(ex + side * 20, eyeY + 5);
      ctx.lineTo(ex + side * 27, eyeY + 1);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    // Open / partially blinking eye clipped cleanly inside circular outline
    ctx.save();
    ctx.beginPath();
    ctx.arc(ex, eyeY, eyeR, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();

    // Clip pupil and partial eyelids strictly inside the eye circle
    ctx.save();
    ctx.clip();

    // Big glossy black pupil + dual crisp white specular highlights (reference look!)
    const px = ex + gazeDx;
    const py = eyeY + gazeDy;
    ctx.beginPath();
    ctx.arc(px, py, pupilR, 0, Math.PI * 2);
    ctx.fillStyle = c.ink;
    ctx.fill();

    // Primary large highlight (top-left/right inside pupil)
    ctx.beginPath();
    ctx.arc(px - pupilR * 0.34, py - pupilR * 0.34, Math.max(3.8, pupilR * 0.34), 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();

    // Secondary small sparkle dot (lower-right inside pupil)
    ctx.beginPath();
    ctx.arc(px + pupilR * 0.32, py + pupilR * 0.32, Math.max(2.2, pupilR * 0.16), 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();

    // Partial blink or thoughtful upper lid drop (flat skin fill + crisp lid line)
    const upperDrop =
      emotion === "thinking" ? Math.max(blink, 0.24) : blink;
    if (upperDrop > 0.04) {
      const lidY = eyeY - eyeR + upperDrop * (eyeR * 1.85);
      ctx.fillStyle = c.skinBase;
      ctx.fillRect(ex - eyeR - 4, eyeY - eyeR - 4, eyeR * 2 + 8, lidY - (eyeY - eyeR) + 4);
      ctx.strokeStyle = c.ink;
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(ex - eyeR - 2, lidY);
      ctx.lineTo(ex + eyeR + 2, lidY);
      ctx.stroke();
    }

    // Joyful lower cheek-squint curve in happy emotion
    if (emotion === "happy" && blink < 0.2) {
      const sqY = eyeY + eyeR - 9;
      ctx.fillStyle = c.skinBase;
      ctx.beginPath();
      ctx.ellipse(ex, sqY + 14, eyeR + 6, 16, 0, Math.PI, Math.PI * 2);
      ctx.fillRect(ex - eyeR - 4, sqY + 13, eyeR * 2 + 8, 22);
      ctx.fill();
      ctx.strokeStyle = c.ink;
      ctx.lineWidth = 5.0;
      ctx.beginPath();
      ctx.ellipse(ex, sqY + 14, eyeR + 2, 16, 0, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    }

    ctx.restore(); // end eye clip

    // Bold dark cartoon eye outline (drawn on top so edge is razor sharp)
    ctx.beginPath();
    ctx.arc(ex, eyeY, eyeR, 0, Math.PI * 2);
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = 5.5;
    ctx.stroke();
    ctx.restore();
  }

  // 5. Bold Expressive Eyebrows (right below the beanie brim, matching reference!)
  ctx.save();
  ctx.fillStyle = c.ink;
  ctx.strokeStyle = c.ink;
  ctx.lineCap = "round";

  for (const side of [-1, 1]) {
    const bx = cx + side * 46;
    let by = 216;
    let angle = side * -0.05;
    let curveLift = -3;

    if (emotion === "happy") {
      by = 211;
      angle = side * -0.10;
      curveLift = -8;
    } else if (emotion === "surprised") {
      by = 204;
      angle = side * -0.12;
      curveLift = -10;
    } else if (emotion === "scared") {
      by = 212;
      angle = side * 0.34; // worried inner-up brow slant
      curveLift = -4;
    } else if (emotion === "thinking") {
      // Exact reference look: one thick flat/furrowed brow, one slightly raised!
      by = side < 0 ? 221 : 213;
      angle = side < 0 ? 0.06 : 0.14;
      curveLift = side < 0 ? 1 : -5;
    }

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(angle);
    ctx.lineWidth = 10.5;
    ctx.beginPath();
    ctx.moveTo(-21, 2);
    ctx.quadraticCurveTo(0, curveLift, 21, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // Optional cute sweat drop on temple in scared emotion
  if (emotion === "scared") {
    ctx.save();
    ctx.fillStyle = "#67C8FF";
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = 3.5;
    const sx = cx + 96;
    const sy = 236;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 16);
    ctx.quadraticCurveTo(sx + 13, sy + 4, sx, sy + 13);
    ctx.quadraticCurveTo(sx - 13, sy + 4, sx, sy - 16);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 6. Cute Pink Inverted Triangle Nose with crisp ink outline (exact reference match!)
  ctx.save();
  const ny = 307;
  ctx.beginPath();
  ctx.moveTo(cx - 11, ny - 6);
  ctx.lineTo(cx + 11, ny - 6);
  ctx.lineTo(cx, ny + 8);
  ctx.closePath();
  ctx.fillStyle = c.nose;
  ctx.fill();
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = 3.8;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();

  // 7. Expressive 2D Mouth (resting smile/expression OR smooth lip-sync open mouth)
  const my = 338;
  const minOpen =
    emotion === "surprised"
      ? 0.48
      : emotion === "scared"
        ? 0.36
        : emotion === "happy"
          ? 0.18
          : 0;
  const effectiveOpen = Math.max(minOpen, mouthOpen);

  ctx.save();
  ctx.strokeStyle = c.ink;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (effectiveOpen <= 0.08) {
    // Crisp closed cartoon mouth line (exact U-smile like reference!)
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    if (emotion === "thinking") {
      // Slight pondering curve
      ctx.moveTo(cx - 16, my + 2);
      ctx.quadraticCurveTo(cx + 2, my - 3, cx + 18, my + 4);
    } else if (emotion === "scared") {
      ctx.moveTo(cx - 18, my + 7);
      ctx.quadraticCurveTo(cx, my - 7, cx + 18, my + 7);
    } else {
      const w = emotion === "happy" ? 26 : 20;
      const depth = emotion === "happy" ? 19 : 14;
      ctx.moveTo(cx - w, my - 4);
      ctx.quadraticCurveTo(cx, my + depth, cx + w, my - 4);
    }
    ctx.stroke();
  } else {
    // Smooth open speaking / expressive mouth with berry cavity + cute pink tongue
    const isRoundO = emotion === "surprised" && mouthOpen < 0.65;
    const rx = isRoundO
      ? 14 + effectiveOpen * 6
      : 16 + effectiveOpen * 16;
    const ry = isRoundO
      ? 15 + effectiveOpen * 10
      : 8 + effectiveOpen * 18;

    ctx.beginPath();
    if (emotion === "scared") {
      // Tense rounded-rectangle / kidney worried open mouth
      ctx.ellipse(cx, my + 3, rx, ry * 0.82, 0, 0, Math.PI * 2);
    } else if (isRoundO) {
      ctx.ellipse(cx, my + 2, rx, ry, 0, 0, Math.PI * 2);
    } else {
      // Cheerful D-shaped / rounded speaking cartoon mouth
      ctx.moveTo(cx - rx, my - 4);
      ctx.quadraticCurveTo(cx, my - 8, cx + rx, my - 4);
      ctx.quadraticCurveTo(cx + rx * 0.92, my + ry * 1.45, cx, my + ry * 1.45);
      ctx.quadraticCurveTo(cx - rx * 0.92, my + ry * 1.45, cx - rx, my - 4);
      ctx.closePath();
    }

    ctx.fillStyle = c.mouthInner;
    ctx.fill();

    // Cute pink tongue clipped inside mouth cavity
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.ellipse(cx, my + ry * 1.15, rx * 0.72, ry * 0.62, 0, 0, Math.PI * 2);
    ctx.fillStyle = c.tongue;
    ctx.fill();
    ctx.restore();

    ctx.lineWidth = 5.0;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Creates a stylized 2D-in-3D cartoon character rig grounded flush at y = 0:
 * - Face is painted directly onto a crisp 1024x512 curved head CanvasTexture
 *   (zero bulging eyes at 3/4 angles, zero eyelid z-fighting on blink).
 * - Signature cat-ear orange beanie (meo) or bunny-ear blue beanie (ban) with ink outlines.
 * - Optional lightbulb pops up on hat during `thinking` emotion.
 * - Exposes world-space anchors & Section 7 geometry inspector.
 */
export function createCharacterRig(characterId = "meo", opts = {}) {
  const preset = getCharacterPreset(characterId);
  const c = preset.colors;
  const p = preset.proportions;

  // Dynamic 1024x512 2D cartoon face canvas texture (browser only; skipped cleanly in Node tests)
  let faceCanvas = null;
  let faceCtx = null;
  let headTexture = null;
  let lastFaceKey = "";

  if (!opts.disableTextures && typeof document !== "undefined") {
    faceCanvas = document.createElement("canvas");
    faceCanvas.width = 1024;
    faceCanvas.height = 512;
    faceCtx = faceCanvas.getContext("2d");
    headTexture = new THREE.CanvasTexture(faceCanvas);
    headTexture.colorSpace = THREE.SRGBColorSpace;
    headTexture.anisotropy = 4;
  }

  // Painted 2D-on-3D jacket torso texture (clean vertical pinstripes + flat lapel chevron, ZERO protruding cones!)
  let torsoTexture = null;
  if (!opts.disableTextures && typeof document !== "undefined") {
    const tc = document.createElement("canvas");
    tc.width = 512;
    tc.height = 256;
    const tctx = tc.getContext("2d");
    if (tctx) {
      tctx.fillStyle = c.outfitMain;
      tctx.fillRect(0, 0, 512, 256);

      // Subtle vertical pinstripes across jacket front (x = 256 is dead-center front +Z)
      tctx.fillStyle = c.outfitStripe;
      tctx.globalAlpha = 0.72;
      for (const ox of [-58, -28, 28, 58]) {
        tctx.fillRect(256 + ox - 3, 28, 6, 200);
      }
      tctx.globalAlpha = 1.0;

      // Subtle dark center zipper seam
      tctx.fillStyle = c.ink;
      tctx.fillRect(256 - 2, 24, 4, 210);

      // Clean flat 2D graphic chest lapel accent on upper-right chest (flush on jacket, no 3D protrusion!)
      tctx.fillStyle = c.outfitStripe;
      tctx.beginPath();
      tctx.moveTo(270, 56);
      tctx.lineTo(318, 64);
      tctx.lineTo(286, 118);
      tctx.closePath();
      tctx.fill();
      tctx.strokeStyle = c.ink;
      tctx.lineWidth = 4;
      tctx.lineJoin = "round";
      tctx.stroke();

      torsoTexture = new THREE.CanvasTexture(tc);
      torsoTexture.colorSpace = THREE.SRGBColorSpace;
      torsoTexture.anisotropy = 4;
    }
  }

  // Stylized cartoon materials with crisp cel-like matte finish & varied roughness
  const materials = {
    outline: new THREE.MeshBasicMaterial({
      color: new THREE.Color(c.ink),
      side: THREE.BackSide,
    }),
    headSkin: new THREE.MeshStandardMaterial({
      color: headTexture ? 0xffffff : new THREE.Color(c.skinBase),
      map: headTexture,
      roughness: 0.76,
      metalness: 0.0,
    }),
    skinPlain: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.skinBase),
      roughness: 0.76,
      metalness: 0.0,
    }),
    hatMain: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.hatMain),
      roughness: 0.62,
      metalness: 0.02,
    }),
    hatShade: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.hatShade),
      roughness: 0.68,
      metalness: 0.02,
    }),
    collar: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.collar),
      roughness: 0.68,
      metalness: 0.02,
    }),
    outfitMain: new THREE.MeshStandardMaterial({
      color: torsoTexture ? 0xffffff : new THREE.Color(c.outfitMain),
      map: torsoTexture,
      roughness: 0.84,
      metalness: 0.02,
    }),
    outfitSleeve: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.outfitMain),
      roughness: 0.84,
      metalness: 0.02,
    }),
    outfitStripe: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.outfitStripe),
      roughness: 0.56,
      metalness: 0.04,
    }),
    pants: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.pants),
      roughness: 0.86,
      metalness: 0.0,
    }),
    shoeMain: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.shoeMain),
      roughness: 0.36,
      metalness: 0.06,
    }),
    shoeSole: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.shoeSole),
      roughness: 0.65,
      metalness: 0.0,
    }),
    tailMain: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.tailMain),
      roughness: 0.72,
      metalness: 0.0,
    }),
    tailTip: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.tailTip),
      roughness: 0.76,
      metalness: 0.0,
    }),
    bulbGlass: new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 0.7,
      roughness: 0.2,
    }),
    bulbBase: new THREE.MeshStandardMaterial({
      color: 0x9aa5b4,
      roughness: 0.4,
      metalness: 0.3,
    }),
    bulbRay: new THREE.MeshBasicMaterial({ color: 0xfef08a }),
  };

  /**
   * Pre-allocated zero-GC flexible 2.5D noodle limb builder (smooth QuadraticBezier tube + matching ink outline).
   * Deforms vertices in-place along (p0 -> p1 -> p2) so rubber-hose arms & legs bend seamlessly at any angle.
   */
  const _nP = new THREE.Vector3();
  const _nT = new THREE.Vector3();
  const _nN = new THREE.Vector3();
  const _nB = new THREE.Vector3();
  const _nRef = new THREE.Vector3();

  function createNoodleTubePair(radius, outlineRadius, mainMat, outlineMat, segs = 14, radSegs = 10) {
    const buildGeo = () => {
      const ringCount = segs + 1;
      const vertsPerRing = radSegs + 1;
      const positions = new Float32Array(ringCount * vertsPerRing * 3);
      const normals = new Float32Array(ringCount * vertsPerRing * 3);
      const indices = [];
      for (let i = 0; i < segs; i += 1) {
        for (let j = 0; j < radSegs; j += 1) {
          const a = i * vertsPerRing + j;
          const b = (i + 1) * vertsPerRing + j;
          const cIdx = (i + 1) * vertsPerRing + (j + 1);
          const d = i * vertsPerRing + (j + 1);
          indices.push(a, b, d, b, cIdx, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
      geo.setIndex(indices);
      return geo;
    };

    const mainGeo = buildGeo();
    const outlineGeo = buildGeo();
    const mainMesh = new THREE.Mesh(mainGeo, mainMat);
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    const outlineMesh = new THREE.Mesh(outlineGeo, outlineMat);
    outlineMesh.castShadow = false;
    outlineMesh.receiveShadow = false;

    const container = new THREE.Group();
    container.add(mainMesh, outlineMesh);

    const writeTube = (geo, r, p0, p1, p2) => {
      const posArr = geo.attributes.position.array;
      const normArr = geo.attributes.normal.array;
      const vertsPerRing = radSegs + 1;

      // Initial parallel-transport reference frame
      _nT.set(2 * (p1[0] - p0[0]), 2 * (p1[1] - p0[1]), 2 * (p1[2] - p0[2]));
      if (_nT.lengthSq() < 1e-6) _nT.set(0, -1, 0);
      _nT.normalize();
      _nRef.set(0, 0, 1);
      if (Math.abs(_nT.dot(_nRef)) > 0.92) _nRef.set(1, 0, 0);
      _nB.crossVectors(_nT, _nRef).normalize();
      _nN.crossVectors(_nB, _nT).normalize();

      for (let i = 0; i <= segs; i += 1) {
        const t = i / segs;
        const inv = 1 - t;
        // Point on Quadratic Bezier
        const px = inv * inv * p0[0] + 2 * inv * t * p1[0] + t * t * p2[0];
        const py = inv * inv * p0[1] + 2 * inv * t * p1[1] + t * t * p2[1];
        const pz = inv * inv * p0[2] + 2 * inv * t * p1[2] + t * t * p2[2];

        // Tangent
        _nT.set(
          2 * inv * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]),
          2 * inv * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]),
          2 * inv * (p1[2] - p0[2]) + 2 * t * (p2[2] - p1[2]),
        );
        if (_nT.lengthSq() < 1e-6) _nT.set(0, -1, 0);
        _nT.normalize();

        // Parallel transport normal to keep tube twist-free
        const dot = _nN.dot(_nT);
        _nN.addScaledVector(_nT, -dot);
        if (_nN.lengthSq() < 1e-6) {
          _nRef.set(0, 0, 1);
          if (Math.abs(_nT.dot(_nRef)) > 0.92) _nRef.set(1, 0, 0);
          _nN.crossVectors(_nT, _nRef).normalize();
        } else {
          _nN.normalize();
        }
        _nB.crossVectors(_nT, _nN).normalize();

        // Slight soft taper at joints for clean 2.5D noodle silhouette
        const ringR = r * (0.94 + 0.06 * Math.sin(t * Math.PI));

        for (let j = 0; j <= radSegs; j += 1) {
          const theta = (j / radSegs) * Math.PI * 2;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          const nx = cosT * _nN.x + sinT * _nB.x;
          const ny = cosT * _nN.y + sinT * _nB.y;
          const nz = cosT * _nN.z + sinT * _nB.z;

          const idx3 = (i * vertsPerRing + j) * 3;
          posArr[idx3] = px + nx * ringR;
          posArr[idx3 + 1] = py + ny * ringR;
          posArr[idx3 + 2] = pz + nz * ringR;
          normArr[idx3] = nx;
          normArr[idx3 + 1] = ny;
          normArr[idx3 + 2] = nz;
        }
      }

      geo.attributes.position.needsUpdate = true;
      geo.attributes.normal.needsUpdate = true;
      geo.computeBoundingSphere();
    };

    return {
      container,
      mainMesh,
      outlineMesh,
      updateCurve(p0, p1, p2) {
        writeTube(mainGeo, radius, p0, p1, p2);
        writeTube(outlineGeo, outlineRadius, p0, p1, p2);
      },
    };
  }

  const root = new THREE.Group();
  root.name = `character_${preset.id}`;

  const bodyGroup = new THREE.Group();
  bodyGroup.name = "bodyGroup";
  root.add(bodyGroup);

  // --- FLEXIBLE 2.5D NOODLE LEGS & CARTOON SHOES (sole bottom mathematically flush at y = 0.000) ---
  const createNoodleLeg = (side) => {
    const legGroup = new THREE.Group();
    legGroup.name = side < 0 ? "leftLeg" : "rightLeg";

    const tube = createNoodleTubePair(0.050, 0.062, materials.pants, materials.outline, 12, 10);
    legGroup.add(tube.container);

    // Smooth hip cap so noodle meets torso seamlessly
    const hipCap = new THREE.Mesh(new THREE.SphereGeometry(0.054, 10, 8), materials.pants);
    hipCap.position.set(side * 0.13, 0.45, 0);
    legGroup.add(hipCap);

    // Rounded cartoon sneaker positioned dynamically at ankle p2 (standing ankle y = 0.09 -> sole bottom y = 0.000!)
    const shoeGroup = new THREE.Group();
    const shoeBody = new THREE.Mesh(
      new THREE.SphereGeometry(0.102, 16, 12),
      materials.shoeMain,
    );
    shoeBody.scale.set(0.92, 0.64, 1.32);
    shoeBody.position.set(0, 0.012, 0.032);
    shoeBody.castShadow = true;
    addInkOutline(shoeBody, materials.outline, 1.07);
    shoeGroup.add(shoeBody);

    // Sole bottom sits at local y = -0.09 -> standing world y = 0.09 - 0.09 = 0.000!
    const sole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.094, 0.098, 0.042, 16),
      materials.shoeSole,
    );
    sole.scale.set(0.93, 1.0, 1.32);
    sole.position.set(0, -0.069, 0.032);
    sole.receiveShadow = true;
    shoeGroup.add(sole);

    const footAnchor = new THREE.Object3D();
    footAnchor.name = side < 0 ? "leftFootAnchor" : "rightFootAnchor";
    footAnchor.position.set(0, -0.09, 0.032);
    shoeGroup.add(footAnchor);

    legGroup.add(shoeGroup);

    const hipPos = [side * 0.13, 0.45, 0];

    function setCurve(mid, end, shoePitch = 0) {
      tube.updateCurve(hipPos, mid, end);
      shoeGroup.position.set(end[0], end[1], end[2]);
      shoeGroup.rotation.set(shoePitch, side * 0.06, 0);
      return {
        p0: [hipPos[0], hipPos[1], hipPos[2]],
        p1: [mid[0], mid[1], mid[2]],
        p2: [end[0], end[1], end[2]],
      };
    }

    return { group: legGroup, shoeGroup, footAnchor, setCurve };
  };

  const leftLegObj = createNoodleLeg(-1);
  const rightLegObj = createNoodleLeg(1);
  bodyGroup.add(leftLegObj.group, rightLegObj.group);

  // --- TORSO (Smooth 2D-painted striped jacket + bright collar — ZERO protruding triangles!) ---
  const torsoGroup = new THREE.Group();
  torsoGroup.name = "torsoGroup";
  torsoGroup.position.set(0, 0.44, 0);
  bodyGroup.add(torsoGroup);

  const torsoMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.285, 28, 20),
    materials.outfitMain,
  );
  torsoMesh.rotation.y = -Math.PI / 2; // u = 0.50 centered strictly at front +Z!
  torsoMesh.scale.set(0.88, 1.24, 1.02); // note X/Z swapped after -PI/2 Y rotation
  torsoMesh.position.set(0, 0.30, 0);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoMesh.name = "torsoJacket";
  addInkOutline(torsoMesh, materials.outline, 1.045);
  torsoGroup.add(torsoMesh);

  // Bright ribbed collar around neck (orange for Meo, sunny yellow for Ban)
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.19, 0.054, 12, 24),
    materials.collar,
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.61, 0);
  collar.castShadow = true;
  addInkOutline(collar, materials.outline, 1.08);
  torsoGroup.add(collar);

  // Short sturdy cream neck connecting torso seamlessly to head
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.15, 0.14, 16),
    materials.skinPlain,
  );
  neck.position.set(0, 0.66, 0);
  torsoGroup.add(neck);

  // --- TAIL ---
  const tailGroup = new THREE.Group();
  tailGroup.name = "tailGroup";
  tailGroup.position.set(0, 0.14, -0.24);
  torsoGroup.add(tailGroup);

  if (preset.species === "cat") {
    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.06, -0.18),
      new THREE.Vector3(0, 0.25, -0.28),
      new THREE.Vector3(0, 0.42, -0.22),
    ]);
    const tailMesh = new THREE.Mesh(
      new THREE.TubeGeometry(tailCurve, 16, 0.048, 10, false),
      materials.tailMain,
    );
    tailMesh.castShadow = true;
    addInkOutline(tailMesh, materials.outline, 1.14);
    tailGroup.add(tailMesh);

    const tailTip = new THREE.Mesh(
      new THREE.SphereGeometry(0.056, 12, 10),
      materials.tailTip,
    );
    tailTip.position.set(0, 0.43, -0.21);
    tailGroup.add(tailTip);
  } else {
    const pomTail = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 14, 12),
      materials.tailMain,
    );
    pomTail.position.set(0, 0.04, -0.07);
    pomTail.castShadow = true;
    addInkOutline(pomTail, materials.outline, 1.08);
    tailGroup.add(pomTail);
  }

  // --- FLEXIBLE 2.5D NOODLE ARMS & CARTOON MITTEN PAWS ---
  const createNoodleArm = (side) => {
    const armGroup = new THREE.Group();
    armGroup.name = side < 0 ? "leftArm" : "rightArm";

    const tube = createNoodleTubePair(0.044, 0.056, materials.outfitSleeve, materials.outline, 14, 10);
    armGroup.add(tube.container);

    const shoulderPos = [side * 0.25, 0.49, 0.01];
    const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.050, 10, 8), materials.outfitSleeve);
    shoulderCap.position.set(shoulderPos[0], shoulderPos[1], shoulderPos[2]);
    addInkOutline(shoulderCap, materials.outline, 1.16);
    armGroup.add(shoulderCap);

    // Cute rounded cartoon mitten paw + accent cuff band at wrist p2
    const handGroup = new THREE.Group();
    const cuff = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), materials.collar);
    cuff.scale.set(1.0, 0.72, 1.0);
    cuff.position.set(0, 0.025, 0);
    handGroup.add(cuff);

    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.070, 14, 12), materials.skinPlain);
    paw.scale.set(0.95, 1.05, 0.88);
    paw.position.set(0, -0.03, 0.01);
    paw.castShadow = true;
    addInkOutline(paw, materials.outline, 1.10);
    handGroup.add(paw);

    const handAnchor = new THREE.Object3D();
    handAnchor.name = side < 0 ? "leftHandAnchor" : "rightHandAnchor";
    handAnchor.position.set(0, -0.04, 0.05);
    handGroup.add(handAnchor);

    armGroup.add(handGroup);

    function setCurve(mid, end) {
      tube.updateCurve(shoulderPos, mid, end);
      handGroup.position.set(end[0], end[1], end[2]);
      // Align hand gently along end tangent (mid -> end)
      const dx = end[0] - mid[0];
      const dy = end[1] - mid[1];
      const dz = end[2] - mid[2];
      const angleZ = Math.atan2(dx, -dy);
      const angleX = Math.atan2(dz, Math.max(0.05, Math.hypot(dx, dy)));
      handGroup.rotation.set(angleX * 0.55, 0, clamp(angleZ, -Math.PI, Math.PI));
      return {
        p0: [shoulderPos[0], shoulderPos[1], shoulderPos[2]],
        p1: [mid[0], mid[1], mid[2]],
        p2: [end[0], end[1], end[2]],
      };
    }

    return { group: armGroup, handGroup, handAnchor, setCurve };
  };

  const leftArmObj = createNoodleArm(-1);
  const rightArmObj = createNoodleArm(1);
  torsoGroup.add(leftArmObj.group, rightArmObj.group);

  // --- HEAD GROUP (2D-in-3D painted curved head + orange/blue beanie hat!) ---
  const headGroup = new THREE.Group();
  headGroup.name = "headGroup";
  headGroup.position.set(0, 1.07, 0);
  torsoGroup.add(headGroup);

  // Main head sphere: rotated -PI/2 on Y so CanvasTexture u=0.50 sits DEAD CENTER FRONT (+Z)!
  const headMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.45, 44, 32),
    materials.headSkin,
  );
  headMesh.rotation.y = -Math.PI / 2;
  headMesh.scale.set(p.headScaleZ, p.headScaleY, p.headScaleX);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headMesh.name = "headSkull";
  addInkOutline(headMesh, materials.outline, 1.032);
  headGroup.add(headMesh);

  // --- BEANIE HAT WITH CAT/BUNNY EARS (exact reference silhouette!) ---
  const hatGroup = new THREE.Group();
  hatGroup.name = "hatGroup";
  headGroup.add(hatGroup);

  // Dome cap sitting snugly over upper crown of head (theta: 0..0.42*PI leaves brow & eyes completely clear!)
  const hatDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.474, 40, 22, 0, Math.PI * 2, 0, Math.PI * 0.42),
    materials.hatMain,
  );
  hatDome.scale.set(p.headScaleX, p.headScaleY, p.headScaleZ);
  hatDome.position.set(0, 0.015, 0);
  hatDome.castShadow = true;
  addInkOutline(hatDome, materials.outline, 1.035);
  hatGroup.add(hatDome);

  // Thick rolled beanie brim cuff around lower edge of hat (just like reference image!)
  const brimY = 0.015 + Math.cos(Math.PI * 0.42) * 0.474 * p.headScaleY;
  const brimR = Math.sin(Math.PI * 0.42) * 0.468;
  const hatBrim = new THREE.Mesh(
    new THREE.TorusGeometry(brimR, 0.048, 14, 40),
    materials.hatMain,
  );
  hatBrim.rotation.x = Math.PI / 2;
  hatBrim.scale.set(p.headScaleX, p.headScaleZ, 1.0);
  hatBrim.position.set(0, brimY, 0);
  hatBrim.castShadow = true;
  addInkOutline(hatBrim, materials.outline, 1.055);
  hatGroup.add(hatBrim);

  // Sculpted ears built onto the beanie hat!
  const createHatEar = (side) => {
    const earPivot = new THREE.Group();
    earPivot.name = side < 0 ? "leftEar" : "rightEar";

    if (preset.species === "cat") {
      // Crisp triangular cat ears poking directly out of the orange beanie (reference look!)
      earPivot.position.set(side * 0.28, 0.34, 0.01);
      earPivot.rotation.set(0.05, side * -0.10, -side * 0.24);

      const earMesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.145, 0.27, 14),
        materials.hatMain,
      );
      earMesh.scale.set(1.0, 1.0, 0.56);
      earMesh.position.set(0, 0.11, 0);
      earMesh.castShadow = true;
      addInkOutline(earMesh, materials.outline, 1.08);
      earPivot.add(earMesh);
    } else {
      // Expressive splayed bunny ears on Ban Nho's blue beanie — wide open center gap for thinking lightbulb!
      earPivot.position.set(side * 0.27, 0.35, -0.02);
      earPivot.rotation.set(-0.06, side * -0.08, -side * 0.38);

      const earOuter = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.088, 0.33, 10, 14),
        materials.hatMain,
      );
      earOuter.scale.set(1.0, 1.0, 0.55);
      earOuter.position.set(0, 0.23, 0);
      earOuter.castShadow = true;
      addInkOutline(earOuter, materials.outline, 1.08);
      earPivot.add(earOuter);

      const earInner = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.048, 0.21, 8, 10),
        materials.collar,
      );
      earInner.scale.set(1.0, 1.0, 0.35);
      earInner.position.set(0, 0.21, 0.036);
      earPivot.add(earInner);
    }
    return earPivot;
  };

  const leftEar = createHatEar(-1);
  const rightEar = createHatEar(1);
  hatGroup.add(leftEar, rightEar);

  // Cute signature idea lightbulb (visible during `thinking` emotion — raised cleanly above splayed bunny ears on ban!)
  const bulbBaseY = preset.species === "bunny" ? 0.63 : 0.51;
  const lightbulbGroup = new THREE.Group();
  lightbulbGroup.name = "ideaLightbulb";
  lightbulbGroup.position.set(0, bulbBaseY, 0.02);
  lightbulbGroup.visible = false;

  const bulbBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.038, 0.06, 12),
    materials.bulbBase,
  );
  bulbBase.position.y = 0.02;
  addInkOutline(bulbBase, materials.outline, 1.15);
  lightbulbGroup.add(bulbBase);

  const bulbSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 16, 14),
    materials.bulbGlass,
  );
  bulbSphere.scale.set(1.0, 1.12, 1.0);
  bulbSphere.position.y = 0.12;
  addInkOutline(bulbSphere, materials.outline, 1.12);
  lightbulbGroup.add(bulbSphere);

  // Subtle cartoon light rays around the bulb
  for (let ri = 0; ri < 5; ri += 1) {
    const angle = -Math.PI * 0.42 + (ri / 4) * (Math.PI * 0.84);
    const ray = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.045, 4, 6), materials.bulbRay);
    ray.position.set(Math.sin(angle) * 0.16, 0.14 + Math.cos(angle) * 0.15, 0);
    ray.rotation.z = -angle;
    lightbulbGroup.add(ray);
  }
  hatGroup.add(lightbulbGroup);

  // --- SURFACE LANDMARK ANCHORS (Attached directly to headGroup on the head skin contour!) ---
  const headTopAnchor = new THREE.Object3D();
  headTopAnchor.name = "headTopAnchor";
  headTopAnchor.position.set(0, preset.species === "cat" ? 0.66 : 0.85, 0);
  headGroup.add(headTopAnchor);

  const chinBottomAnchor = new THREE.Object3D();
  chinBottomAnchor.name = "chinBottomAnchor";
  chinBottomAnchor.position.set(0, -0.44, 0.10);
  headGroup.add(chinBottomAnchor);

  const faceCenterAnchor = new THREE.Object3D();
  faceCenterAnchor.name = "faceCenterAnchor";
  faceCenterAnchor.position.set(0, -0.03, 0.445);
  headGroup.add(faceCenterAnchor);

  // Exact surface points matching the painted 2D features on the curved head sphere
  const leftEyeAnchor = new THREE.Object3D();
  leftEyeAnchor.name = "leftEyeAnchor";
  leftEyeAnchor.position.set(-0.14, -0.025, 0.425);
  headGroup.add(leftEyeAnchor);

  const rightEyeAnchor = new THREE.Object3D();
  rightEyeAnchor.name = "rightEyeAnchor";
  rightEyeAnchor.position.set(0.14, -0.025, 0.425);
  headGroup.add(rightEyeAnchor);

  const noseAnchor = new THREE.Object3D();
  noseAnchor.name = "noseAnchor";
  noseAnchor.position.set(0, -0.135, 0.425);
  headGroup.add(noseAnchor);

  const mouthAnchor = new THREE.Object3D();
  mouthAnchor.name = "mouthAnchor";
  mouthAnchor.position.set(0, -0.225, 0.39);
  headGroup.add(mouthAnchor);

  const baseEarRotL = leftEar.rotation.clone();
  const baseEarRotR = rightEar.rotation.clone();

  // Track current logical facial & noodle limb state for unit tests & 2.5D rigging control
  const faceState = {
    emotion: "calm",
    blink: 0,
    mouthOpen: 0,
    lookX: 0,
    lookY: 0,
    faceMode: "painted-head-texture",
  };

  const noodleState = {
    leftArm: { p0: [-0.25, 0.49, 0.01], p1: [-0.42, 0.32, 0.04], p2: [-0.36, 0.12, 0.08] },
    rightArm: { p0: [0.25, 0.49, 0.01], p1: [0.42, 0.32, 0.04], p2: [0.36, 0.12, 0.08] },
    leftLeg: { p0: [-0.13, 0.45, 0], p1: [-0.16, 0.27, 0.04], p2: [-0.14, 0.09, 0] },
    rightLeg: { p0: [0.13, 0.45, 0], p1: [0.16, 0.27, 0.04], p2: [0.14, 0.09, 0] },
  };

  function updateFaceTextureIfNeeded() {
    const key = [
      faceState.emotion,
      Math.round(faceState.blink * 20),
      Math.round(faceState.mouthOpen * 20),
      Math.round(faceState.lookX * 20),
      Math.round(faceState.lookY * 20),
    ].join("|");
    if (key === lastFaceKey) return;
    lastFaceKey = key;

    if (faceCtx && headTexture) {
      drawFaceToCanvas(faceCtx, preset, faceState);
      headTexture.needsUpdate = true;
    }
  }

  /**
   * Pure deterministic pose setter — updates painted facial texture, hat/ears,
   * and smooth 2.5D noodle limbs solely from input parameters.
   */
  function setPose(pose = {}) {
    const emotion = pose.emotion ?? "calm";
    const action = pose.action ?? "idle";
    const t = pose.timeSec ?? 0;
    const blink = action === "sleep" ? 1.0 : clamp(pose.blink ?? 0, 0, 1);
    const mouthOpen = clamp(pose.mouthOpen ?? 0, 0, 1);
    const headYaw = pose.headYaw ?? 0;
    const headPitch = pose.headPitch ?? 0;

    let lookX = pose.lookX ?? 0;
    let lookY = pose.lookY ?? 0;
    if (emotion === "thinking" && pose.lookX === undefined) {
      lookX = 0.25;
      lookY = -0.18;
    }

    faceState.emotion = emotion;
    faceState.blink = blink;
    faceState.mouthOpen = mouthOpen;
    faceState.lookX = lookX;
    faceState.lookY = lookY;
    updateFaceTextureIfNeeded();

    // Reset base transforms cleanly before applying deterministic pose
    bodyGroup.position.set(0, 0, 0);
    bodyGroup.rotation.set(0, 0, 0);
    torsoGroup.position.set(0, 0.44, 0);
    torsoGroup.rotation.set(0, 0, 0);
    headGroup.position.set(0, 1.07, 0);
    headGroup.rotation.set(headPitch, headYaw, 0);

    tailGroup.rotation.set(0, Math.sin(t * 3.0) * 0.28, 0);

    leftEar.rotation.copy(baseEarRotL);
    rightEar.rotation.copy(baseEarRotR);
    lightbulbGroup.visible = emotion === "thinking";
    if (lightbulbGroup.visible) {
      lightbulbGroup.position.y = bulbBaseY + Math.sin(t * 5.0) * 0.015;
    }

    // Subtle ear attitude per emotion
    if (emotion === "surprised") {
      leftEar.rotation.z = baseEarRotL.z * 0.65;
      rightEar.rotation.z = baseEarRotR.z * 0.65;
    } else if (emotion === "scared") {
      leftEar.rotation.z = baseEarRotL.z * 1.45;
      rightEar.rotation.z = baseEarRotR.z * 1.45;
      leftEar.rotation.x = -0.22;
      rightEar.rotation.x = -0.22;
    } else if (emotion === "thinking") {
      headGroup.rotation.z += 0.06;
      // Keep bunny ears clearly splayed away from the centered idea lightbulb
      if (preset.species === "cat") {
        rightEar.rotation.z = baseEarRotR.z * 1.22;
      } else {
        leftEar.rotation.z = baseEarRotL.z * 1.15;
        rightEar.rotation.z = baseEarRotR.z * 1.15;
      }
    }

    // Default flexible 2.5D noodle limb curves (idle standing, feet flush at y = 0.000)
    const breath = Math.sin(t * 2.4) * 0.012;
    torsoGroup.position.y = 0.44 + breath;

    let lArmMid = [-0.43, 0.30, 0.04];
    let lArmEnd = [-0.36, 0.10 + breath * 0.6, 0.09];
    let rArmMid = [0.43, 0.30, 0.04];
    let rArmEnd = [0.36, 0.10 + breath * 0.6, 0.09];

    let lLegMid = [-0.16, 0.27, 0.04];
    let lLegEnd = [-0.14, 0.09, 0.0];
    let rLegMid = [0.16, 0.27, 0.04];
    let rLegEnd = [0.14, 0.09, 0.0];
    let lShoePitch = 0;
    let rShoePitch = 0;

    if (action === "talk") {
      const g1 = Math.sin(t * 5.0);
      const g2 = Math.cos(t * 4.4);
      torsoGroup.rotation.z = Math.sin(t * 3.0) * 0.032;
      headGroup.rotation.z += Math.sin(t * 2.8) * 0.04;
      // Expressive rubber-hose conversational arcs
      lArmMid = [-0.47, 0.32, 0.10];
      lArmEnd = [-0.39, 0.34 + g1 * 0.09, 0.26];
      rArmMid = [0.49, 0.36, 0.12];
      rArmEnd = [0.42, 0.44 + g2 * 0.11, 0.28];
    } else if (action === "wave") {
      const w = Math.sin(t * 9.0);
      headGroup.rotation.z += 0.07;
      tailGroup.rotation.y = Math.sin(t * 7.5) * 0.48;
      // Left noodle arm relaxed on hip, right noodle arm curving playfully high overhead
      lArmMid = [-0.46, 0.30, 0.04];
      lArmEnd = [-0.34, 0.14, 0.08];
      rArmMid = [0.54, 0.64, 0.08];
      rArmEnd = [0.44 + w * 0.14, 0.94 + Math.cos(t * 9.0) * 0.04, 0.12];
    } else if (action === "jump") {
      const hop = Math.abs(Math.sin(t * 5.2));
      bodyGroup.position.y = hop * 0.24;
      // Joyful curved U-shape noodle arms raised high + playful bent noodle knees!
      lArmMid = [-0.52, 0.62, 0.05];
      lArmEnd = [-0.42, 0.88 + hop * 0.06, 0.10];
      rArmMid = [0.52, 0.62, 0.05];
      rArmEnd = [0.42, 0.88 + hop * 0.06, 0.10];

      lLegMid = [-0.20, 0.28 + hop * 0.06, 0.14 * hop];
      lLegEnd = [-0.17, 0.09 + hop * 0.10, -0.05 * hop];
      rLegMid = [0.20, 0.28 + hop * 0.06, 0.10 * hop];
      rLegEnd = [0.17, 0.09 + hop * 0.08, 0.04 * hop];
      lShoePitch = 0.22 * hop;
      rShoePitch = -0.18 * hop;
    } else if (action === "run") {
      const stride = Math.sin(t * 10.5);
      bodyGroup.position.y = Math.abs(stride) * 0.07;
      torsoGroup.rotation.x = 0.14;
      // Sweeping rubber-hose noodle arms & stride legs
      lArmMid = [-0.46, 0.34, -stride * 0.16];
      lArmEnd = [-0.38, 0.28 + Math.max(0, -stride) * 0.14, -stride * 0.26];
      rArmMid = [0.46, 0.34, stride * 0.16];
      rArmEnd = [0.38, 0.28 + Math.max(0, stride) * 0.14, stride * 0.26];

      lLegMid = [-0.16, 0.27, 0.08 + stride * 0.14];
      lLegEnd = [-0.14, 0.09 + Math.max(0, stride) * 0.08, stride * 0.22];
      rLegMid = [0.16, 0.27, 0.08 - stride * 0.14];
      rLegEnd = [0.14, 0.09 + Math.max(0, -stride) * 0.08, -stride * 0.22];
      lShoePitch = -stride * 0.35;
      rShoePitch = stride * 0.35;
    } else if (action === "sleep") {
      torsoGroup.rotation.x = 0.12;
      headGroup.rotation.x += 0.18;
      headGroup.rotation.z += 0.14;
      // Soft curled sleepy noodle arms tucked near chest
      lArmMid = [-0.38, 0.32, 0.14];
      lArmEnd = [-0.20, 0.26, 0.26];
      rArmMid = [0.38, 0.32, 0.14];
      rArmEnd = [0.20, 0.26, 0.26];
    }

    // Apply optional custom 2.5D noodle pose overrides directly from caller
    if (pose.noodleArms?.left?.mid) lArmMid = pose.noodleArms.left.mid;
    if (pose.noodleArms?.left?.end) lArmEnd = pose.noodleArms.left.end;
    if (pose.noodleArms?.right?.mid) rArmMid = pose.noodleArms.right.mid;
    if (pose.noodleArms?.right?.end) rArmEnd = pose.noodleArms.right.end;
    if (pose.noodleLegs?.left?.mid) lLegMid = pose.noodleLegs.left.mid;
    if (pose.noodleLegs?.left?.end) lLegEnd = pose.noodleLegs.left.end;
    if (pose.noodleLegs?.right?.mid) rLegMid = pose.noodleLegs.right.mid;
    if (pose.noodleLegs?.right?.end) rLegEnd = pose.noodleLegs.right.end;

    noodleState.leftArm = leftArmObj.setCurve(lArmMid, lArmEnd);
    noodleState.rightArm = rightArmObj.setCurve(rArmMid, rArmEnd);
    noodleState.leftLeg = leftLegObj.setCurve(lLegMid, lLegEnd, lShoePitch);
    noodleState.rightLeg = rightLegObj.setCurve(rLegMid, rLegEnd, rShoePitch);
  }

  // Initialize default calm idle pose
  setPose({ emotion: "calm", action: "idle", timeSec: 0, blink: 0, mouthOpen: 0 });

  /**
   * Verifies Section 7 mandatory visual invariants against a Three.js camera:
   * 1. Face anchors and head mesh belong strictly inside headGroup (painted directly on head skin;
   *    zero protruding eye meshes or z-fighting eyelid overlays).
   * 2. Eyes, nose, and mouth sit in front of head center along the camera view ray.
   * 3. Head/face screen bounds stay inside safe viewport area [0.02..0.98].
   * 4. Standing feet sit flush at ground y = 0.
   */
  function inspectGeometry(camera) {
    root.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);

    const isChildOf = (obj, ancestor) => {
      let cur = obj.parent;
      while (cur) {
        if (cur === ancestor) return true;
        cur = cur.parent;
      }
      return false;
    };

    const faceAttachedToHead =
      isChildOf(headMesh, headGroup) &&
      isChildOf(leftEyeAnchor, headGroup) &&
      isChildOf(rightEyeAnchor, headGroup) &&
      isChildOf(noseAnchor, headGroup) &&
      isChildOf(mouthAnchor, headGroup);

    // Regression invariant: zero protruding eyeball/eyelid meshes attached to head
    const hasProtrudingEyeMeshes = headGroup.children.some(
      (ch) => ch.name === "leftEyeGroup" || ch.name === "rightEyeGroup",
    );

    headGroup.getWorldPosition(_vHead);
    camera.getWorldPosition(_vCam);
    _vToCam.subVectors(_vCam, _vHead).normalize();

    const checkInFront = (anchorObj) => {
      anchorObj.getWorldPosition(_vFeature);
      _vFeature.sub(_vHead);
      return _vFeature.dot(_vToCam) > 0.05;
    };

    const featuresInFront = {
      leftEye: checkInFront(leftEyeAnchor),
      rightEye: checkInFront(rightEyeAnchor),
      nose: checkInFront(noseAnchor),
      mouth: checkInFront(mouthAnchor),
    };
    const allFeaturesFacingCamera =
      featuresInFront.leftEye &&
      featuresInFront.rightEye &&
      featuresInFront.nose &&
      featuresInFront.mouth;

    const landmarkObjs = [
      headTopAnchor,
      chinBottomAnchor,
      faceCenterAnchor,
      leftEyeAnchor,
      rightEyeAnchor,
      noseAnchor,
      mouthAnchor,
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const obj of landmarkObjs) {
      obj.getWorldPosition(_vProj);
      _vProj.project(camera);
      const sx = (_vProj.x + 1) * 0.5;
      const sy = (1 - _vProj.y) * 0.5;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }

    const faceBounds = {
      minX: Number(minX.toFixed(4)),
      maxX: Number(maxX.toFixed(4)),
      minY: Number(minY.toFixed(4)),
      maxY: Number(maxY.toFixed(4)),
    };
    const insideSafeArea =
      faceBounds.minX >= 0.02 &&
      faceBounds.maxX <= 0.98 &&
      faceBounds.minY >= 0.02 &&
      faceBounds.maxY <= 0.98;

    const worldBox = new THREE.Box3().setFromObject(root);
    const groundOffsetY = Number(worldBox.min.y.toFixed(4));

    return {
      ok: faceAttachedToHead && !hasProtrudingEyeMeshes && allFeaturesFacingCamera && insideSafeArea,
      faceAttachedToHead,
      hasProtrudingEyeMeshes,
      allFeaturesFacingCamera,
      featuresInFront,
      faceBounds,
      insideSafeArea,
      groundOffsetY,
      worldHeight: Number((worldBox.max.y - worldBox.min.y).toFixed(4)),
    };
  }

  function dispose() {
    root.traverse((obj) => {
      if (obj.isMesh && obj.geometry) {
        obj.geometry.dispose();
      }
    });
    for (const mat of Object.values(materials)) {
      mat.dispose();
    }
    if (headTexture) {
      headTexture.dispose();
    }
    if (torsoTexture) {
      torsoTexture.dispose();
    }
  }

  return {
    id: preset.id,
    limbStyle: "noodle",
    preset,
    root,
    faceState,
    noodleState,
    parts: {
      bodyGroup,
      torsoGroup,
      headGroup,
      headMesh,
      hatGroup,
      leftEar,
      rightEar,
      lightbulbGroup,
      leftArm: leftArmObj.group,
      rightArm: rightArmObj.group,
      leftLeg: leftLegObj.group,
      rightLeg: rightLegObj.group,
      tailGroup,
    },
    anchors: {
      leftHand: leftArmObj.handAnchor,
      rightHand: rightArmObj.handAnchor,
      leftFoot: leftLegObj.footAnchor,
      rightFoot: rightLegObj.footAnchor,
      headTop: headTopAnchor,
      chinBottom: chinBottomAnchor,
      faceCenter: faceCenterAnchor,
      leftEye: leftEyeAnchor,
      rightEye: rightEyeAnchor,
      nose: noseAnchor,
      mouth: mouthAnchor,
    },
    setPose,
    inspectGeometry,
    dispose,
  };
}
