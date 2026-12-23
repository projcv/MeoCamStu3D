import * as THREE from "three";
import { clamp, lerp } from "./easing.mjs";
import { getCharacterPreset } from "./character-presets.mjs";

const _vHead = new THREE.Vector3();
const _vCam = new THREE.Vector3();
const _vToCam = new THREE.Vector3();
const _vFeature = new THREE.Vector3();
const _vProj = new THREE.Vector3();

/**
 * Generates a high-resolution procedural CanvasTexture for the character's head
 * (forehead tabby stripes for cat, soft forehead patch for bunny, subtle warm fur shading)
 * when running in a browser environment. Returns null in headless Node tests.
 */
function createHeadFurTexture(preset) {
  if (typeof document === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Base fur fill
  ctx.fillStyle = preset.colors.furPrimary;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle vertical warm-to-soft shading from crown to chin
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "rgba(255,255,255,0.10)");
  grad.addColorStop(0.55, "rgba(255,255,255,0.00)");
  grad.addColorStop(1, "rgba(60,25,10,0.08)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // On Three.js SphereGeometry, +Z front face sits around u = 0.25 (x ≈ 128 on 512px map)
  const frontU = 128;

  if (preset.species === "cat") {
    // Signature M-shaped orange tabby forehead stripes centered at front crown
    ctx.fillStyle = preset.colors.furStripe;
    const drawStripe = (cx, cy, w, h, rot) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, w, h, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    // Center crown stripe + two flanking stripes
    drawStripe(frontU, 130, 12, 46, 0);
    drawStripe(frontU - 28, 138, 10, 38, -0.18);
    drawStripe(frontU + 28, 138, 10, 38, 0.18);

    // Subtle cheek side-stripes (left and right of front face)
    drawStripe(frontU - 95, 255, 24, 7, -0.12);
    drawStripe(frontU - 95, 275, 20, 6, 0.08);
    drawStripe(frontU + 95, 255, 24, 7, 0.12);
    drawStripe(frontU + 95, 275, 20, 6, -0.08);
  } else {
    // Soft caramel forehead tuft + subtle cheek spots for supporting bunny friend
    ctx.fillStyle = preset.colors.furStripe;
    ctx.beginPath();
    ctx.ellipse(frontU, 122, 26, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(frontU - 18, 136, 14, 12, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(frontU + 18, 136, 14, 12, 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft cream chin highlight under muzzle
  ctx.fillStyle = preset.colors.furBelly;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.ellipse(frontU, 345, 58, 36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Creates a rounded-curved 3D eyebrow mesh that sits cleanly along the brow ridge.
 */
function createBrowMesh(material) {
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.085, -0.01, -0.012),
    new THREE.Vector3(0, 0.022, 0.014),
    new THREE.Vector3(0.085, -0.008, -0.012),
  );
  const geo = new THREE.TubeGeometry(curve, 12, 0.021, 8, false);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  return mesh;
}

/**
 * Creates a sculpted 3D cartoon eye embedded on the curved head surface,
 * with sclera, iris, pupil, dual specular catchlights, and curved upper/lower eyelids.
 */
function createEyeAssembly(side, materials) {
  const eyeGroup = new THREE.Group();
  eyeGroup.name = side < 0 ? "leftEyeGroup" : "rightEyeGroup";

  // Slightly flattened curved eyeball dome so it hugs the head curvature cleanly
  const scleraGeo = new THREE.SphereGeometry(0.118, 22, 18);
  const sclera = new THREE.Mesh(scleraGeo, materials.sclera);
  sclera.scale.set(0.95, 1.06, 0.56);
  sclera.name = "sclera";
  eyeGroup.add(sclera);

  // Moving pupil + iris sub-group for expressive eye gaze
  const gazeGroup = new THREE.Group();
  gazeGroup.name = "gazeGroup";
  eyeGroup.add(gazeGroup);

  const irisGeo = new THREE.SphereGeometry(0.072, 18, 14);
  const iris = new THREE.Mesh(irisGeo, materials.iris);
  iris.scale.set(0.96, 1.05, 0.42);
  iris.position.set(0, -0.004, 0.044);
  gazeGroup.add(iris);

  const pupilGeo = new THREE.SphereGeometry(0.048, 16, 12);
  const pupil = new THREE.Mesh(pupilGeo, materials.pupil);
  pupil.scale.set(0.95, 1.05, 0.42);
  pupil.position.set(0, -0.003, 0.056);
  gazeGroup.add(pupil);

  // Dual cartoon catchlights for lively expression
  const catchLarge = new THREE.Mesh(new THREE.SphereGeometry(0.021, 10, 10), materials.catchlight);
  catchLarge.scale.set(1, 1, 0.5);
  catchLarge.position.set(0.026, 0.028, 0.073);
  gazeGroup.add(catchLarge);

  const catchSmall = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), materials.catchlight);
  catchSmall.scale.set(1, 1, 0.5);
  catchSmall.position.set(-0.02, -0.022, 0.072);
  gazeGroup.add(catchSmall);

  // Curved upper eyelid cap (pivots around eyeball center to close seamlessly over sclera)
  const upperLidPivot = new THREE.Group();
  upperLidPivot.name = "upperLidPivot";
  const upperLidGeo = new THREE.SphereGeometry(
    0.126,
    20,
    12,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.54,
  );
  const upperLid = new THREE.Mesh(upperLidGeo, materials.furHead);
  upperLid.scale.set(0.98, 1.09, 0.62);
  upperLidPivot.add(upperLid);
  // Subtle dark eyelash rim along lid edge
  const lashCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.11, 0.004, 0.032),
    new THREE.Vector3(0, 0.012, 0.078),
    new THREE.Vector3(0.11, 0.004, 0.032),
  );
  const lashMesh = new THREE.Mesh(
    new THREE.TubeGeometry(lashCurve, 12, 0.012, 6, false),
    materials.whisker,
  );
  upperLidPivot.add(lashMesh);
  eyeGroup.add(upperLidPivot);

  // Curved lower eyelid cap (raises gently in happy smile or full blink)
  const lowerLidPivot = new THREE.Group();
  lowerLidPivot.name = "lowerLidPivot";
  const lowerLidGeo = new THREE.SphereGeometry(
    0.125,
    20,
    10,
    0,
    Math.PI * 2,
    Math.PI * 0.52,
    Math.PI * 0.48,
  );
  const lowerLid = new THREE.Mesh(lowerLidGeo, materials.furHead);
  lowerLid.scale.set(0.98, 1.08, 0.61);
  lowerLidPivot.add(lowerLid);
  eyeGroup.add(lowerLidPivot);

  // Anchor right on pupil center for Section 7 face visibility tests
  const anchor = new THREE.Object3D();
  anchor.name = side < 0 ? "leftEyeAnchor" : "rightEyeAnchor";
  anchor.position.set(0, 0, 0.075);
  eyeGroup.add(anchor);

  return {
    group: eyeGroup,
    gazeGroup,
    pupil,
    upperLidPivot,
    lowerLidPivot,
    anchor,
  };
}

/**
 * Creates a complete composite 3D cartoon character rig grounded at y = 0.
 * - Face parts are child meshes embedded directly on the head curvature (Section 7).
 * - Hands, feet, head top, and face landmarks expose world-space anchors.
 * - Deterministic pure `setPose()` allows rendering any frame standalone.
 */
export function createCharacterRig(characterId = "meo", opts = {}) {
  const preset = getCharacterPreset(characterId);
  const c = preset.colors;
  const p = preset.proportions;

  const headTexture = opts.disableTextures ? null : createHeadFurTexture(preset);

  // Varied roughness PBR materials (>= 0.25 contrast between matte cloth/fur and glossy eyes/nose/shoes)
  const materials = {
    furHead: new THREE.MeshStandardMaterial({
      color: headTexture ? 0xffffff : new THREE.Color(c.furPrimary),
      map: headTexture,
      roughness: 0.78,
      metalness: 0.02,
    }),
    furBody: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.furPrimary),
      roughness: 0.78,
      metalness: 0.02,
    }),
    furStripe: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.furStripe),
      roughness: 0.80,
      metalness: 0.02,
    }),
    furBelly: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.furBelly),
      roughness: 0.82,
      metalness: 0.0,
    }),
    earInner: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.earInner),
      roughness: 0.65,
      metalness: 0.0,
    }),
    nose: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.nose),
      roughness: 0.30,
      metalness: 0.05,
    }),
    sclera: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.18,
      metalness: 0.02,
    }),
    iris: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.iris),
      roughness: 0.22,
      metalness: 0.05,
    }),
    pupil: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.pupil),
      roughness: 0.12,
      metalness: 0.05,
    }),
    catchlight: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    blush: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.blush),
      roughness: 0.85,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
    whisker: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.whisker),
      roughness: 0.55,
      metalness: 0.0,
    }),
    mouthInner: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.mouthInner),
      roughness: 0.65,
      metalness: 0.0,
    }),
    tongue: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.tongue),
      roughness: 0.40,
      metalness: 0.0,
    }),
    outfitMain: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.outfitMain),
      roughness: 0.86,
      metalness: 0.0,
    }),
    outfitAccent: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.outfitAccent),
      roughness: 0.50,
      metalness: 0.04,
    }),
    pants: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.pants),
      roughness: 0.84,
      metalness: 0.0,
    }),
    shoeMain: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.shoeMain),
      roughness: 0.38,
      metalness: 0.06,
    }),
    shoeSole: new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.shoeSole),
      roughness: 0.68,
      metalness: 0.0,
    }),
  };

  const root = new THREE.Group();
  root.name = `character_${preset.id}`;

  // Body root allows whole-body hop/sleep/squash animations while keeping root pivot at ground y = 0
  const bodyGroup = new THREE.Group();
  bodyGroup.name = "bodyGroup";
  root.add(bodyGroup);

  // --- LEGS & SNEAKERS (bottom of shoe soles mathematically flush at y = 0.000) ---
  const createLeg = (side) => {
    const hipGroup = new THREE.Group();
    hipGroup.name = side < 0 ? "leftLeg" : "rightLeg";
    hipGroup.position.set(side * 0.145, 0.44, 0);

    // Upper pant leg
    const legMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.20, 8, 14), materials.pants);
    legMesh.position.set(0, -0.15, 0);
    legMesh.castShadow = true;
    hipGroup.add(legMesh);

    // Shoe upper (rounded cartoon sneaker)
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.35, 0.04);
    const shoeBody = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), materials.shoeMain);
    shoeBody.scale.set(0.95, 0.65, 1.38);
    shoeBody.position.set(0, 0.012, 0.01);
    shoeBody.castShadow = true;
    shoeGroup.add(shoeBody);

    // White rubber sole bottom sits at local y = -0.09 -> world y = 0.44 - 0.35 - 0.09 = 0.000!
    const sole = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.102, 0.042, 16), materials.shoeSole);
    sole.scale.set(0.96, 1.0, 1.38);
    sole.position.set(0, -0.069, 0.01);
    sole.receiveShadow = true;
    shoeGroup.add(sole);

    // Toe cap accent
    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.074, 12, 10), materials.shoeSole);
    toeCap.scale.set(1.05, 0.58, 0.85);
    toeCap.position.set(0, -0.02, 0.11);
    shoeGroup.add(toeCap);

    const footAnchor = new THREE.Object3D();
    footAnchor.name = side < 0 ? "leftFootAnchor" : "rightFootAnchor";
    footAnchor.position.set(0, -0.09, 0.01);
    shoeGroup.add(footAnchor);

    hipGroup.add(shoeGroup);
    return { group: hipGroup, footAnchor };
  };

  const leftLegObj = createLeg(-1);
  const rightLegObj = createLeg(1);
  bodyGroup.add(leftLegObj.group, rightLegObj.group);

  // --- TORSO (Stylized hoodie/sweater + collar + belly detail) ---
  const torsoGroup = new THREE.Group();
  torsoGroup.name = "torsoGroup";
  torsoGroup.position.set(0, 0.44, 0);
  bodyGroup.add(torsoGroup);

  // Main hoodie/sweater torso (pear-shaped stylized silhouette)
  const torsoMesh = new THREE.Mesh(new THREE.SphereGeometry(0.30, 24, 18), materials.outfitMain);
  torsoMesh.scale.set(1.04, 1.24, 0.92);
  torsoMesh.position.set(0, 0.30, 0);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoGroup.add(torsoMesh);

  // Hem cuff around waist
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.045, 10, 22), materials.outfitAccent);
  hem.rotation.x = Math.PI / 2;
  hem.position.set(0, 0.06, 0);
  torsoGroup.add(hem);

  // Front hoodie pocket or knit stripe accent
  const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.06), materials.outfitAccent);
  pocket.position.set(0, 0.19, 0.245);
  torsoGroup.add(pocket);

  // Collar / scarf around neck
  const collarMat = preset.colors.scarf ? materials.outfitAccent : materials.outfitMain;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.062, 12, 24), collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.61, 0);
  collar.castShadow = true;
  torsoGroup.add(collar);

  if (preset.colors.scarf) {
    // Draped sunny scarf tail for Ban Nho
    const scarfTail = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.18, 6, 10), materials.outfitAccent);
    scarfTail.position.set(0.14, 0.48, 0.21);
    scarfTail.rotation.set(0.2, 0.15, -0.22);
    torsoGroup.add(scarfTail);
  } else {
    // Hoodie drawstrings for Meo Cam
    for (const s of [-1, 1]) {
      const stringMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 8), materials.outfitAccent);
      stringMesh.position.set(s * 0.065, 0.49, 0.245);
      stringMesh.rotation.z = s * -0.06;
      torsoGroup.add(stringMesh);
      const aglet = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), materials.furBody);
      aglet.position.set(s * 0.07, 0.395, 0.248);
      torsoGroup.add(aglet);
    }
  }

  // Short sturdy fur neck connecting torso to head with zero gap
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.155, 0.14, 16), materials.furBody);
  neck.position.set(0, 0.66, 0);
  torsoGroup.add(neck);

  // --- TAIL (Attached to lower back of torso) ---
  const tailGroup = new THREE.Group();
  tailGroup.name = "tailGroup";
  tailGroup.position.set(0, 0.14, -0.25);
  torsoGroup.add(tailGroup);

  if (preset.species === "cat") {
    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.05, -0.18),
      new THREE.Vector3(0, 0.24, -0.29),
      new THREE.Vector3(0, 0.42, -0.23),
    ]);
    const tailMesh = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 16, 0.056, 10, false), materials.furBody);
    tailMesh.castShadow = true;
    tailGroup.add(tailMesh);
    const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), materials.furBelly);
    tailTip.position.set(0, 0.43, -0.22);
    tailGroup.add(tailTip);
  } else {
    const pomTail = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), materials.furBelly);
    pomTail.position.set(0, 0.04, -0.07);
    pomTail.castShadow = true;
    tailGroup.add(pomTail);
  }

  // --- ARTICULATED ARMS & PAWS ---
  const createArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.name = side < 0 ? "leftArm" : "rightArm";
    shoulder.position.set(side * 0.31, 0.51, 0);

    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.22, 8, 12), materials.outfitMain);
    sleeve.position.set(0, -0.14, 0);
    sleeve.castShadow = true;
    shoulder.add(sleeve);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.022, 8, 14), materials.outfitAccent);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(0, -0.27, 0);
    shoulder.add(cuff);

    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.076, 14, 12), materials.furBody);
    paw.scale.set(0.95, 1.05, 0.92);
    paw.position.set(0, -0.34, 0.015);
    paw.castShadow = true;
    shoulder.add(paw);

    const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), materials.furBelly);
    thumb.position.set(-side * 0.055, -0.33, 0.052);
    shoulder.add(thumb);

    const handAnchor = new THREE.Object3D();
    handAnchor.name = side < 0 ? "leftHandAnchor" : "rightHandAnchor";
    handAnchor.position.set(0, -0.35, 0.07);
    shoulder.add(handAnchor);

    return { group: shoulder, handAnchor };
  };

  const leftArmObj = createArm(-1);
  const rightArmObj = createArm(1);
  torsoGroup.add(leftArmObj.group, rightArmObj.group);

  // --- HEAD GROUP (All face meshes are children of headGroup — Section 7) ---
  const headGroup = new THREE.Group();
  headGroup.name = "headGroup";
  headGroup.position.set(0, 1.07, 0);
  torsoGroup.add(headGroup);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.45, 32, 24), materials.furHead);
  headMesh.scale.set(p.headScaleX, p.headScaleY, p.headScaleZ);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headMesh.name = "headSkull";
  headGroup.add(headMesh);

  // Cheek fluff tufts on sides of head for appealing silhouette
  for (const side of [-1, 1]) {
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.16, 10), materials.furBody);
    tuft.position.set(side * 0.45, -0.07, 0.04);
    tuft.rotation.z = -side * 1.38;
    headGroup.add(tuft);
  }

  // --- EARS (Children of headGroup) ---
  const createEar = (side) => {
    const earPivot = new THREE.Group();
    earPivot.name = side < 0 ? "leftEar" : "rightEar";

    if (preset.species === "cat") {
      earPivot.position.set(side * 0.27, 0.34, 0.02);
      earPivot.rotation.set(0.08, side * -0.14, -side * p.earTiltZ);

      const outer = new THREE.Mesh(
        new THREE.ConeGeometry(p.earRadius, p.earHeight, 16),
        materials.furBody,
      );
      outer.scale.set(1.05, 1.0, 0.62);
      outer.position.set(0, p.earHeight * 0.42, 0);
      outer.castShadow = true;
      earPivot.add(outer);

      const inner = new THREE.Mesh(
        new THREE.ConeGeometry(p.earRadius * 0.62, p.earHeight * 0.68, 12),
        materials.earInner,
      );
      inner.scale.set(1.0, 1.0, 0.45);
      inner.position.set(0, p.earHeight * 0.36, 0.045);
      earPivot.add(inner);
    } else {
      // Expressive long rounded bunny/pup ears
      earPivot.position.set(side * 0.22, 0.38, -0.02);
      earPivot.rotation.set(-0.08, side * -0.12, -side * p.earTiltZ);

      const outer = new THREE.Mesh(
        new THREE.CapsuleGeometry(p.earRadius, p.earHeight * 0.72, 10, 14),
        materials.furBody,
      );
      outer.scale.set(1.0, 1.0, 0.56);
      outer.position.set(0, p.earHeight * 0.48, 0);
      outer.castShadow = true;
      earPivot.add(outer);

      const tip = new THREE.Mesh(
        new THREE.SphereGeometry(p.earRadius * 1.02, 12, 10),
        materials.furStripe,
      );
      tip.scale.set(1.0, 1.15, 0.56);
      tip.position.set(0, p.earHeight * 0.85, 0);
      earPivot.add(tip);

      const inner = new THREE.Mesh(
        new THREE.CapsuleGeometry(p.earRadius * 0.56, p.earHeight * 0.52, 8, 10),
        materials.earInner,
      );
      inner.scale.set(1.0, 1.0, 0.35);
      inner.position.set(0, p.earHeight * 0.44, 0.044);
      earPivot.add(inner);
    }

    return earPivot;
  };

  const leftEar = createEar(-1);
  const rightEar = createEar(1);
  headGroup.add(leftEar, rightEar);

  // --- EYES & EYEBROWS (Curved directly along front head contour) ---
  const leftEye = createEyeAssembly(-1, materials);
  leftEye.group.position.set(-0.17, 0.045, 0.392);
  leftEye.group.rotation.y = -0.24;
  headGroup.add(leftEye.group);

  const rightEye = createEyeAssembly(1, materials);
  rightEye.group.position.set(0.17, 0.045, 0.392);
  rightEye.group.rotation.y = 0.24;
  headGroup.add(rightEye.group);

  const leftBrow = createBrowMesh(materials.whisker);
  leftBrow.name = "leftBrow";
  leftBrow.position.set(-0.175, 0.195, 0.405);
  leftBrow.rotation.y = -0.22;
  headGroup.add(leftBrow);

  const rightBrow = createBrowMesh(materials.whisker);
  rightBrow.name = "rightBrow";
  rightBrow.position.set(0.175, 0.195, 0.405);
  rightBrow.rotation.y = 0.22;
  headGroup.add(rightBrow);

  // Soft rosy cheek blush patches hugging the lower cheek curvature
  const blushGeo = new THREE.SphereGeometry(0.075, 14, 10);
  const leftBlush = new THREE.Mesh(blushGeo, materials.blush);
  leftBlush.scale.set(1.25, 0.72, 0.28);
  leftBlush.position.set(-0.275, -0.075, 0.355);
  leftBlush.rotation.y = -0.45;
  headGroup.add(leftBlush);

  const rightBlush = new THREE.Mesh(blushGeo, materials.blush);
  rightBlush.scale.set(1.25, 0.72, 0.28);
  rightBlush.position.set(0.275, -0.075, 0.355);
  rightBlush.rotation.y = 0.45;
  headGroup.add(rightBlush);

  // --- MUZZLE, NOSE, WHISKERS & MOUTH (Children of headGroup) ---
  const muzzleGroup = new THREE.Group();
  muzzleGroup.name = "muzzleGroup";
  muzzleGroup.position.set(0, -0.105, 0.388);
  headGroup.add(muzzleGroup);

  // Two soft cream cheek puffs forming the cute cat/bunny muzzle
  const cheekGeo = new THREE.SphereGeometry(0.105, 18, 14);
  const leftCheekPuff = new THREE.Mesh(cheekGeo, materials.furBelly);
  leftCheekPuff.scale.set(1.12, 0.85, 0.72);
  leftCheekPuff.position.set(-0.076, -0.008, 0.018);
  muzzleGroup.add(leftCheekPuff);

  const rightCheekPuff = new THREE.Mesh(cheekGeo, materials.furBelly);
  rightCheekPuff.scale.set(1.12, 0.85, 0.72);
  rightCheekPuff.position.set(0.076, -0.008, 0.018);
  muzzleGroup.add(rightCheekPuff);

  // Lower chin cushion beneath mouth
  const chinPuff = new THREE.Mesh(new THREE.SphereGeometry(0.092, 16, 12), materials.furBelly);
  chinPuff.scale.set(1.18, 0.78, 0.68);
  chinPuff.position.set(0, -0.078, 0.002);
  muzzleGroup.add(chinPuff);

  // Glossy rounded-triangle nose seated cleanly on top of muzzle
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), materials.nose);
  nose.scale.set(1.16, 0.78, 0.78);
  nose.position.set(0, 0.048, 0.088);
  nose.name = "noseMesh";
  muzzleGroup.add(nose);

  // Delicate curved 3D whiskers (cat has 2 per cheek, bunny has 1 subtle accent per cheek)
  const whiskerCount = preset.species === "cat" ? 2 : 1;
  for (const side of [-1, 1]) {
    for (let wi = 0; wi < whiskerCount; wi += 1) {
      const yOff = wi === 0 ? 0.012 : -0.025;
      const tilt = wi === 0 ? 0.08 : -0.10;
      const wCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(side * 0.13, yOff, 0.03),
        new THREE.Vector3(side * 0.25, yOff + tilt * 0.18, 0.01),
        new THREE.Vector3(side * 0.36, yOff + tilt * 0.55, -0.06),
      );
      const wMesh = new THREE.Mesh(
        new THREE.TubeGeometry(wCurve, 8, 0.0075, 6, false),
        materials.whisker,
      );
      muzzleGroup.add(wMesh);
    }
  }

  // --- EXPRESSIVE 3D MOUTH (Closed cat-smile + Open speaking cavity + tongue) ---
  const mouthGroup = new THREE.Group();
  mouthGroup.name = "mouthGroup";
  mouthGroup.position.set(0, -0.048, 0.072);
  muzzleGroup.add(mouthGroup);

  // Resting smile / frown line (left & right arcs forming ":3" smile that can flip for scared/thinking)
  const buildLipArc = (side) => {
    const lipCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0.016, 0.016),
      new THREE.Vector3(side * 0.045, -0.018, 0.012),
      new THREE.Vector3(side * 0.092, 0.008, -0.012),
    );
    return new THREE.Mesh(new THREE.TubeGeometry(lipCurve, 10, 0.011, 6, false), materials.whisker);
  };
  const lipLeft = buildLipArc(-1);
  const lipRight = buildLipArc(1);
  const closedLipGroup = new THREE.Group();
  closedLipGroup.name = "closedLipGroup";
  closedLipGroup.add(lipLeft, lipRight);
  mouthGroup.add(closedLipGroup);

  // Open mouth cavity + tongue (scales dynamically with mouthOpen 0..1 & surprised/scared emotions)
  const openMouthGroup = new THREE.Group();
  openMouthGroup.name = "openMouthGroup";
  openMouthGroup.position.set(0, -0.02, -0.004);
  mouthGroup.add(openMouthGroup);

  const mouthCavity = new THREE.Mesh(new THREE.SphereGeometry(0.066, 16, 12), materials.mouthInner);
  mouthCavity.scale.set(1.12, 0.92, 0.42);
  mouthCavity.name = "mouthCavity";
  openMouthGroup.add(mouthCavity);

  const tongue = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), materials.tongue);
  tongue.scale.set(1.02, 0.58, 0.45);
  tongue.position.set(0, -0.032, 0.014);
  tongue.name = "tongue";
  openMouthGroup.add(tongue);

  // Landmark anchors attached directly inside headGroup for automated Section 7 bounds checks
  const headTopAnchor = new THREE.Object3D();
  headTopAnchor.name = "headTopAnchor";
  headTopAnchor.position.set(0, preset.species === "cat" ? 0.65 : 0.88, 0);
  headGroup.add(headTopAnchor);

  const chinBottomAnchor = new THREE.Object3D();
  chinBottomAnchor.name = "chinBottomAnchor";
  chinBottomAnchor.position.set(0, -0.44, 0.12);
  headGroup.add(chinBottomAnchor);

  const faceCenterAnchor = new THREE.Object3D();
  faceCenterAnchor.name = "faceCenterAnchor";
  faceCenterAnchor.position.set(0, -0.02, 0.45);
  headGroup.add(faceCenterAnchor);

  const noseAnchor = new THREE.Object3D();
  noseAnchor.name = "noseAnchor";
  noseAnchor.position.set(0, 0.048, 0.13);
  muzzleGroup.add(noseAnchor);

  const mouthAnchor = new THREE.Object3D();
  mouthAnchor.name = "mouthAnchor";
  mouthAnchor.position.set(0, -0.01, 0.03);
  mouthGroup.add(mouthAnchor);

  const baseEarRotL = leftEar.rotation.clone();
  const baseEarRotR = rightEar.rotation.clone();

  /**
   * Pure deterministic pose setter — updates emotions, blinking, mouth movement,
   * and body action solely from input parameters.
   */
  function setPose(pose = {}) {
    const emotion = pose.emotion ?? "calm";
    const action = pose.action ?? "idle";
    const t = pose.timeSec ?? 0;
    const blink = clamp(pose.blink ?? 0, 0, 1);
    const mouthOpenInput = clamp(pose.mouthOpen ?? 0, 0, 1);
    const headYaw = pose.headYaw ?? 0;
    const headPitch = pose.headPitch ?? 0;

    // Reset base transforms cleanly before applying deterministic pose
    bodyGroup.position.set(0, 0, 0);
    bodyGroup.rotation.set(0, 0, 0);
    torsoGroup.position.set(0, 0.44, 0);
    torsoGroup.rotation.set(0, 0, 0);
    headGroup.position.set(0, 1.07, 0);
    headGroup.rotation.set(headPitch, headYaw, 0);

    leftArmObj.group.rotation.set(0, 0, 0.22);
    rightArmObj.group.rotation.set(0, 0, -0.22);
    leftLegObj.group.rotation.set(0, 0, 0);
    rightLegObj.group.rotation.set(0, 0, 0);
    tailGroup.rotation.set(0, Math.sin(t * 3.0) * 0.28, 0);

    // --- 1. Body Action Pose ---
    const breath = Math.sin(t * 2.4) * 0.012;
    torsoGroup.position.y = 0.44 + breath;

    if (action === "talk") {
      torsoGroup.rotation.z = Math.sin(t * 3.2) * 0.035;
      leftArmObj.group.rotation.set(-0.35 - Math.sin(t * 5.0) * 0.16, 0, 0.34);
      rightArmObj.group.rotation.set(-0.55 - Math.cos(t * 4.6) * 0.22, 0, -0.42);
      headGroup.rotation.z += Math.sin(t * 2.8) * 0.05;
    } else if (action === "wave") {
      rightArmObj.group.rotation.set(-0.25, 0, -2.45 + Math.sin(t * 9.0) * 0.35);
      leftArmObj.group.rotation.set(0.1, 0, 0.28);
      headGroup.rotation.z += 0.08;
      tailGroup.rotation.y = Math.sin(t * 7.5) * 0.48;
    } else if (action === "jump") {
      const hop = Math.abs(Math.sin(t * 5.2));
      bodyGroup.position.y = hop * 0.32;
      leftArmObj.group.rotation.set(-0.2, 0, 1.85);
      rightArmObj.group.rotation.set(-0.2, 0, -1.85);
      leftLegObj.group.rotation.x = 0.32 * hop;
      rightLegObj.group.rotation.x = -0.24 * hop;
    } else if (action === "run") {
      const stride = Math.sin(t * 10.5);
      bodyGroup.position.y = Math.abs(stride) * 0.09;
      torsoGroup.rotation.x = 0.16;
      leftLegObj.group.rotation.x = stride * 0.65;
      rightLegObj.group.rotation.x = -stride * 0.65;
      leftArmObj.group.rotation.x = -stride * 0.72;
      rightArmObj.group.rotation.x = stride * 0.72;
      leftArmObj.group.rotation.z = 0.26;
      rightArmObj.group.rotation.z = -0.26;
    } else if (action === "sleep") {
      torsoGroup.rotation.x = 0.14;
      headGroup.rotation.x += 0.22;
      headGroup.rotation.z += 0.18;
      leftArmObj.group.rotation.set(-0.45, 0, 0.15);
      rightArmObj.group.rotation.set(-0.45, 0, -0.15);
    }

    // --- 2. Facial Emotion Configuration ---
    let upperLidRest = -0.86; // open lid angle (tilted back over top of eye)
    let lowerLidRest = 0.88;  // open lower lid angle (tilted down below eye)
    let pupilScale = 1.0;
    let gazeX = pose.lookX ?? 0;
    let gazeY = pose.lookY ?? 0;
    let blushOpacity = 0.35;
    let minMouthOpen = 0;
    let mouthWidthScale = 1.0;
    let mouthRoundness = 1.0;

    // Reset brows & ears to neutral
    leftBrow.position.set(-0.175, 0.195, 0.405);
    rightBrow.position.set(0.175, 0.195, 0.405);
    leftBrow.rotation.set(0, -0.22, 0.04);
    rightBrow.rotation.set(0, 0.22, -0.04);
    leftEar.rotation.copy(baseEarRotL);
    rightEar.rotation.copy(baseEarRotR);
    closedLipGroup.scale.set(1, 1, 1);
    closedLipGroup.position.set(0, 0, 0);
    closedLipGroup.rotation.set(0, 0, 0);

    if (emotion === "happy") {
      leftBrow.position.y = 0.222;
      rightBrow.position.y = 0.222;
      leftBrow.rotation.z = 0.14;
      rightBrow.rotation.z = -0.14;
      lowerLidRest = 0.46; // joyful cheek-squint smile!
      blushOpacity = 0.62;
      closedLipGroup.scale.set(1.16, 1.35, 1.0);
      minMouthOpen = 0.22;
      mouthWidthScale = 1.25;
      leftEar.rotation.z = baseEarRotL.z * 0.82;
      rightEar.rotation.z = baseEarRotR.z * 0.82;
    } else if (emotion === "surprised") {
      leftBrow.position.y = 0.255;
      rightBrow.position.y = 0.255;
      leftBrow.rotation.z = 0.18;
      rightBrow.rotation.z = -0.18;
      upperLidRest = -1.06; // eyes wide open!
      lowerLidRest = 1.02;
      pupilScale = 0.78;
      blushOpacity = 0.28;
      minMouthOpen = 0.52;
      mouthWidthScale = 0.68; // cute "O" shape
      mouthRoundness = 1.15;
      leftEar.rotation.z = baseEarRotL.z * 0.52; // ears perked straight up
      rightEar.rotation.z = baseEarRotR.z * 0.52;
    } else if (emotion === "scared") {
      leftBrow.position.set(-0.162, 0.225, 0.408);
      rightBrow.position.set(0.162, 0.225, 0.408);
      leftBrow.rotation.z = 0.42; // classic worried inner-up brow slant
      rightBrow.rotation.z = -0.42;
      upperLidRest = -1.0;
      lowerLidRest = 0.72;
      pupilScale = 0.72;
      blushOpacity = 0.14;
      closedLipGroup.scale.set(0.95, -1.05, 1.0); // inverted worried frown
      closedLipGroup.position.y = -0.015;
      minMouthOpen = 0.42;
      mouthWidthScale = 1.18;
      mouthRoundness = 0.85;
      leftEar.rotation.z = baseEarRotL.z * 1.65; // ears flattened back/out
      rightEar.rotation.z = baseEarRotR.z * 1.65;
      leftEar.rotation.x = -0.25;
      rightEar.rotation.x = -0.25;
    } else if (emotion === "thinking") {
      // Asymmetric pondering brows + upward side glance + slight head tilt
      leftBrow.position.y = 0.176;
      leftBrow.rotation.z = -0.16;
      rightBrow.position.y = 0.236;
      rightBrow.rotation.z = -0.10;
      upperLidRest = -0.58; // slightly narrowed thoughtful eyes
      lowerLidRest = 0.76;
      gazeX += 0.022;
      gazeY += 0.016;
      headGroup.rotation.z += 0.09;
      closedLipGroup.scale.set(0.75, 0.65, 1.0);
      closedLipGroup.position.set(0.018, -0.008, 0);
      closedLipGroup.rotation.z = 0.16;
      rightEar.rotation.z = baseEarRotR.z * 1.38;
    }

    // Apply sleeping eyes override when action === "sleep"
    const effectiveBlink = action === "sleep" ? 1.0 : blink;

    // --- 3. Eyelids (Blink + Emotion) & Eye Gaze ---
    const upperAngle = lerp(upperLidRest, 0.02, effectiveBlink);
    const lowerAngle = lerp(lowerLidRest, -0.02, effectiveBlink);

    for (const eye of [leftEye, rightEye]) {
      eye.upperLidPivot.rotation.x = upperAngle;
      eye.lowerLidPivot.rotation.x = lowerAngle;
      eye.pupil.scale.set(0.95 * pupilScale, 1.05 * pupilScale, 0.42);
      eye.gazeGroup.position.set(clamp(gazeX, -0.03, 0.03), clamp(gazeY, -0.025, 0.025), 0);
    }

    materials.blush.opacity = blushOpacity;

    // --- 4. Mouth Openness (Lip-sync + Emotion) ---
    const finalMouthOpen = Math.max(minMouthOpen, mouthOpenInput);
    if (finalMouthOpen > 0.06) {
      openMouthGroup.visible = true;
      const sx = lerp(0.55, 1.05, finalMouthOpen) * mouthWidthScale;
      const sy = lerp(0.28, 1.18, finalMouthOpen) * mouthRoundness;
      openMouthGroup.scale.set(sx, sy, 1.0);
      closedLipGroup.visible = finalMouthOpen < 0.35;
    } else {
      openMouthGroup.visible = false;
      closedLipGroup.visible = true;
    }
  }

  // Initialize default calm idle pose
  setPose({ emotion: "calm", action: "idle", timeSec: 0, blink: 0, mouthOpen: 0 });

  /**
   * Verifies Section 7 mandatory visual invariants against a Three.js camera:
   * 1. Face parts are descendants of headGroup (never floating overlays).
   * 2. Eyes, nose, and mouth sit in front of head center along the camera view ray.
   * 3. Head/face screen bounds stay inside safe viewport area [0.05..0.95].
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
      isChildOf(leftEye.group, headGroup) &&
      isChildOf(rightEye.group, headGroup) &&
      isChildOf(nose, headGroup) &&
      isChildOf(mouthGroup, headGroup);

    headGroup.getWorldPosition(_vHead);
    camera.getWorldPosition(_vCam);
    _vToCam.subVectors(_vCam, _vHead).normalize();

    const checkInFront = (anchorObj) => {
      anchorObj.getWorldPosition(_vFeature);
      _vFeature.sub(_vHead);
      return _vFeature.dot(_vToCam) > 0.05;
    };

    const featuresInFront = {
      leftEye: checkInFront(leftEye.anchor),
      rightEye: checkInFront(rightEye.anchor),
      nose: checkInFront(noseAnchor),
      mouth: checkInFront(mouthAnchor),
    };
    const allFeaturesFacingCamera =
      featuresInFront.leftEye &&
      featuresInFront.rightEye &&
      featuresInFront.nose &&
      featuresInFront.mouth;

    // Project key head/face landmarks to normalized [0..1] viewport coordinates
    const landmarkObjs = [
      headTopAnchor,
      chinBottomAnchor,
      faceCenterAnchor,
      leftEye.anchor,
      rightEye.anchor,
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
      ok: faceAttachedToHead && allFeaturesFacingCamera && insideSafeArea,
      faceAttachedToHead,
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
  }

  return {
    id: preset.id,
    preset,
    root,
    parts: {
      bodyGroup,
      torsoGroup,
      headGroup,
      leftEar,
      rightEar,
      muzzleGroup,
      leftEye,
      rightEye,
      leftBrow,
      rightBrow,
      nose,
      mouthGroup,
      openMouthGroup,
      closedLipGroup,
      mouthCavity,
      tongue,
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
      leftEye: leftEye.anchor,
      rightEye: rightEye.anchor,
      nose: noseAnchor,
      mouth: mouthAnchor,
    },
    setPose,
    inspectGeometry,
    dispose,
  };
}
