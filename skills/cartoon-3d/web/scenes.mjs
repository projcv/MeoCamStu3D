/**
 * Multi-layer 3D environments for the `cartoon-3d` skill (Section 7):
 * - `bedroom`: cozy 3-layer indoor room with bed & desk anchors, window sunbeam, bookshelf, poster.
 * - `street`: open-air 3-layer daytime street (NO indoor wall box) with sky dome, clouds,
 *             distant hills/rooftops, horizon fog, school gate, houses, trees, bench anchor.
 */

function createOutline(THREE, mesh, outlineMat, scale = 1.03) {
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.scale.setScalar(scale);
  outline.castShadow = false;
  outline.receiveShadow = false;
  mesh.add(outline);
  return outline;
}

function makePlankTexture(THREE, disableTextures) {
  if (disableTextures || typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#D8A97C";
  ctx.fillRect(0, 0, 512, 512);

  const plankH = 64;
  for (let y = 0; y < 512; y += plankH) {
    ctx.fillStyle = y % 128 === 0 ? "#D4A373" : "#DDB186";
    ctx.fillRect(0, y, 512, plankH - 3);
    ctx.fillStyle = "#B5835A";
    ctx.fillRect(0, y + plankH - 3, 512, 3);
    const seamX = ((y * 3) % 380) + 60;
    ctx.fillRect(seamX, y, 3, plankH);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function makeSidewalkTexture(THREE, disableTextures) {
  if (disableTextures || typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#DFD8CE";
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = "#C4BCB0";
  ctx.lineWidth = 4;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
  return tex;
}

function makePosterTexture(THREE, disableTextures) {
  if (disableTextures || typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 320;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#FFF4E6";
  ctx.fillRect(0, 0, 256, 320);
  ctx.fillStyle = "#FF8A45";
  ctx.beginPath();
  ctx.arc(128, 132, 66, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1B1F27";
  ctx.fillRect(42, 234, 172, 16);
  ctx.fillStyle = "#F26B1D";
  ctx.fillRect(68, 264, 120, 12);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSchoolSignTexture(THREE, disableTextures) {
  if (disableTextures || typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#24477B";
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = "#F4C254";
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 42px 'Be Vietnam Pro', 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("TRƯỜNG TIỂU HỌC", 256, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the `bedroom` scene (3+ depth layers, grounded props, explicit bed & desk anchors).
 */
export function buildBedroomScene(THREE, opts = {}) {
  const disableTextures = Boolean(opts.disableTextures);
  const group = new THREE.Group();
  group.name = "scene_bedroom";

  const textures = [];
  const materials = [];
  const trackMat = (m) => {
    materials.push(m);
    return m;
  };

  const outlineMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0x222633, side: THREE.BackSide }),
  );
  const wallMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfff5e8, roughness: 0.92 }));
  const wainscotMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf6dfc6, roughness: 0.88 }));
  const trimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 }));
  const woodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc28552, roughness: 0.72 }));
  const darkWoodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8f5d38, roughness: 0.75 }));
  const duvetMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf47a32, roughness: 0.85 }));
  const pillowMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.9 }));
  const rugMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffe2c2, roughness: 0.95 }));
  const rugTrimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf26b1d, roughness: 0.9 }));
  const skyPaneMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x9cd6ff }));
  const sunbeamMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xfff0b8, transparent: true, opacity: 0.16, depthWrite: false }),
  );
  const plantLeafMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4ca66b, roughness: 0.78 }));
  const potMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd97343, roughness: 0.82 }));
  const clockRedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe6493c, roughness: 0.52 }));
  const metalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xcbd2dc, roughness: 0.35, metalness: 0.35 }));
  const lampGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff2b0 }));

  const floorTex = makePlankTexture(THREE, disableTextures);
  if (floorTex) textures.push(floorTex);
  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: floorTex ? 0xffffff : 0xd8a97c,
      map: floorTex,
      roughness: 0.86,
    }),
  );

  // --- LAYER 1: Background (walls, window with morning sky, bookshelf, framed poster) ---
  const layerBg = new THREE.Group();
  layerBg.name = "layer1_background";
  group.add(layerBg);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 11), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 1.0);
  floor.receiveShadow = true;
  layerBg.add(floor);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.6, 5.2, 0.2), wallMat);
  backWall.position.set(0, 2.6, -3.7);
  backWall.receiveShadow = true;
  layerBg.add(backWall);

  const wainscotBack = new THREE.Mesh(new THREE.BoxGeometry(9.5, 1.15, 0.24), wainscotMat);
  wainscotBack.position.set(0, 0.575, -3.66);
  layerBg.add(wainscotBack);

  const chairRail = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.08, 0.28), trimMat);
  chairRail.position.set(0, 1.16, -3.64);
  layerBg.add(chairRail);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.2, 5.2, 11), wallMat);
  leftWall.position.set(-4.3, 2.6, 1.2);
  leftWall.receiveShadow = true;
  layerBg.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.2, 5.2, 11), wallMat);
  rightWall.position.set(4.3, 2.6, 1.2);
  rightWall.receiveShadow = true;
  layerBg.add(rightWall);

  // Sunny morning window centered on back wall
  const windowGroup = new THREE.Group();
  windowGroup.position.set(0, 2.55, -3.55);
  const skyPane = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.55), skyPaneMat);
  windowGroup.add(skyPane);

  // Window clouds & sun
  const winSun = new THREE.Mesh(new THREE.CircleGeometry(0.22, 20), lampGlowMat);
  winSun.position.set(0.55, 0.42, 0.01);
  windowGroup.add(winSun);

  const winCloud = new THREE.Mesh(new THREE.CircleGeometry(0.24, 16), pillowMat);
  winCloud.scale.set(1.6, 0.72, 1);
  winCloud.position.set(-0.35, 0.22, 0.015);
  windowGroup.add(winCloud);

  // Window mullions & sill
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.12, 0.14), trimMat);
  frameTop.position.set(0, 0.80, 0.04);
  const frameBot = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.14, 0.22), trimMat);
  frameBot.position.set(0, -0.80, 0.07);
  const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.66, 0.14), trimMat);
  frameL.position.set(-0.98, 0, 0.04);
  const frameR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.66, 0.14), trimMat);
  frameR.position.set(0.98, 0, 0.04);
  const barV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.56, 0.08), trimMat);
  barV.position.set(0, 0, 0.04);
  const barH = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.06, 0.08), trimMat);
  barH.position.set(0, 0.05, 0.04);
  windowGroup.add(frameTop, frameBot, frameL, frameR, barV, barH);

  // Gentle diagonal sunbeam shaft
  const sunbeam = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 3.6), sunbeamMat);
  sunbeam.position.set(-0.15, -1.1, 1.15);
  sunbeam.rotation.set(-0.55, 0, 0.12);
  windowGroup.add(sunbeam);
  layerBg.add(windowGroup);

  // Framed wall poster on back-left
  const posterTex = makePosterTexture(THREE, disableTextures);
  if (posterTex) textures.push(posterTex);
  const posterMat = trackMat(
    new THREE.MeshBasicMaterial({ color: posterTex ? 0xffffff : 0xff8a45, map: posterTex }),
  );
  const posterFrame = new THREE.Mesh(new THREE.BoxGeometry(0.88, 1.08, 0.06), darkWoodMat);
  posterFrame.position.set(-1.95, 2.45, -3.56);
  const posterArt = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.96), posterMat);
  posterArt.position.set(0, 0, 0.035);
  posterFrame.add(posterArt);
  layerBg.add(posterFrame);

  // Bookshelf on back-right wall with colorful books
  const shelfGroup = new THREE.Group();
  shelfGroup.position.set(2.35, 0, -3.22);
  const shelfBody = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.35, 0.44), woodMat);
  shelfBody.position.y = 1.175;
  shelfBody.castShadow = true;
  shelfBody.receiveShadow = true;
  shelfGroup.add(shelfBody);

  const bookColors = [0xf26b1d, 0x3b82c4, 0xf4b942, 0x4ca66b, 0xd9534f];
  for (let row = 0; row < 3; row += 1) {
    const shelfY = 0.55 + row * 0.62;
    const recess = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.48, 0.08), darkWoodMat);
    recess.position.set(0, shelfY + 0.24, 0.19);
    shelfGroup.add(recess);
    for (let b = 0; b < 5; b += 1) {
      const bMat = trackMat(
        new THREE.MeshStandardMaterial({ color: bookColors[(row * 2 + b) % bookColors.length], roughness: 0.72 }),
      );
      const book = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34 + (b % 2) * 0.06, 0.24), bMat);
      book.position.set(-0.36 + b * 0.17, shelfY + 0.18, 0.14);
      shelfGroup.add(book);
    }
  }
  layerBg.add(shelfGroup);

  // --- LAYER 2: Midground (bed with anchor, study desk with alarm clock & anchor, circular rug) ---
  const layerMg = new THREE.Group();
  layerMg.name = "layer2_midground";
  group.add(layerMg);

  // Cozy wooden bed on left-midground
  const bedGroup = new THREE.Group();
  bedGroup.name = "prop_bed";
  bedGroup.position.set(-1.75, 0, -1.95);

  const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.32, 2.25), woodMat);
  bedFrame.position.y = 0.26;
  bedFrame.castShadow = true;
  bedFrame.receiveShadow = true;
  createOutline(THREE, bedFrame, outlineMat, 1.018);
  bedGroup.add(bedFrame);

  const headboard = new THREE.Mesh(new THREE.BoxGeometry(1.72, 1.15, 0.14), darkWoodMat);
  headboard.position.set(0, 0.64, -1.08);
  headboard.castShadow = true;
  bedGroup.add(headboard);

  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.24, 2.12), pillowMat);
  mattress.position.set(0, 0.48, 0.02);
  mattress.receiveShadow = true;
  bedGroup.add(mattress);

  const duvet = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.22, 1.48), duvetMat);
  duvet.position.set(0, 0.56, 0.32);
  duvet.castShadow = true;
  duvet.receiveShadow = true;
  bedGroup.add(duvet);

  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.18, 0.48), pillowMat);
  pillow.position.set(0, 0.65, -0.72);
  pillow.castShadow = true;
  bedGroup.add(pillow);

  // Explicit bed anchor (declared per Section 7)
  const bedAnchor = new THREE.Object3D();
  bedAnchor.name = "anchor_bed";
  bedAnchor.position.set(0.35, 0.62, 0.45);
  bedGroup.add(bedAnchor);
  layerMg.add(bedGroup);

  // Study desk on right-midground with alarm clock & warm lamp
  const deskGroup = new THREE.Group();
  deskGroup.name = "prop_desk";
  deskGroup.position.set(1.85, 0, -1.90);

  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.09, 0.82), woodMat);
  deskTop.position.y = 0.80;
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  deskGroup.add(deskTop);

  for (const lx of [-0.64, 0.64]) {
    for (const lz of [-0.32, 0.32]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 0.08), darkWoodMat);
      leg.position.set(lx, 0.39, lz);
      leg.castShadow = true;
      deskGroup.add(leg);
    }
  }

  // Cute ringing alarm clock on desk
  const clockGroup = new THREE.Group();
  clockGroup.name = "prop_alarm_clock";
  clockGroup.position.set(-0.36, 0.96, 0.12);
  const clockBody = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 18), clockRedMat);
  clockBody.rotation.x = Math.PI / 2;
  const clockFace = new THREE.Mesh(new THREE.CircleGeometry(0.088, 18), pillowMat);
  clockFace.position.z = 0.042;
  const bellL = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), metalMat);
  bellL.position.set(-0.08, 0.11, 0);
  const bellR = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), metalMat);
  bellR.position.set(0.08, 0.11, 0);
  clockGroup.add(clockBody, clockFace, bellL, bellR);
  deskGroup.add(clockGroup);

  // Warm desk lamp
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.05, 16), metalMat);
  lampBase.position.set(0.42, 0.87, -0.14);
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.38, 10), metalMat);
  lampStem.position.set(0.42, 1.06, -0.14);
  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.22, 16), duvetMat);
  lampShade.position.set(0.38, 1.24, -0.10);
  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), lampGlowMat);
  lampBulb.position.set(0.38, 1.15, -0.10);
  deskGroup.add(lampBase, lampStem, lampShade, lampBulb);

  const deskAnchor = new THREE.Object3D();
  deskAnchor.name = "anchor_desk";
  deskAnchor.position.set(-0.36, 0.85, 0.32);
  deskGroup.add(deskAnchor);
  layerMg.add(deskGroup);

  // Soft circular rug centered under actor performance zone
  const rugOuter = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.58, 0.016, 36), rugTrimMat);
  rugOuter.position.set(0, 0.004, 0.15);
  rugOuter.receiveShadow = true;
  const rugInner = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.38, 0.018, 36), rugMat);
  rugInner.position.set(0, 0.005, 0.15);
  rugInner.receiveShadow = true;
  layerMg.add(rugOuter, rugInner);

  // --- LAYER 3: Foreground framing accents (potted plant + stool + ground anchor) ---
  const layerFg = new THREE.Group();
  layerFg.name = "layer3_foreground";
  group.add(layerFg);

  const plantGroup = new THREE.Group();
  plantGroup.position.set(-2.35, 0, 1.15);
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.36, 16), potMat);
  pot.position.y = 0.18;
  pot.castShadow = true;
  plantGroup.add(pot);
  for (let i = 0; i < 4; i += 1) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), plantLeafMat);
    const ang = (i / 4) * Math.PI * 2 + 0.4;
    leaf.scale.set(0.7, 1.4, 0.5);
    leaf.position.set(Math.cos(ang) * 0.14, 0.48 + (i % 2) * 0.1, Math.sin(ang) * 0.14);
    leaf.rotation.z = Math.cos(ang) * 0.35;
    leaf.castShadow = true;
    plantGroup.add(leaf);
  }
  layerFg.add(plantGroup);

  const groundAnchor = new THREE.Object3D();
  groundAnchor.name = "anchor_ground";
  groundAnchor.position.set(0, 0, 0.15);
  layerFg.add(groundAnchor);

  const slots = {
    left: { x: -0.54, y: 0, z: 0.15 },
    center: { x: 0, y: 0, z: 0.15 },
    right: { x: 0.54, y: 0, z: 0.15 },
  };

  function update(timeSec, activeEvents = []) {
    // Gentle alarm clock wiggle when an alarm SFX event is active nearby
    const ringing = activeEvents.some(
      (ev) => ev.type === "sfx" && ev.id === "alarm" && Math.abs(timeSec - ev.timeSec) <= 1.2,
    );
    clockGroup.rotation.z = ringing ? Math.sin(timeSec * 38) * 0.18 : 0;
    clockGroup.position.y = ringing ? 0.96 + Math.abs(Math.sin(timeSec * 24)) * 0.04 : 0.96;
  }

  function dispose() {
    group.traverse((obj) => {
      if (obj.isMesh && obj.geometry) obj.geometry.dispose();
    });
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
  }

  return {
    id: "bedroom",
    group,
    isOutdoor: false,
    layerCount: 3,
    layers: [layerBg, layerMg, layerFg],
    backgroundColor: 0xfbf3e8,
    fog: null,
    wallBounds: { minX: -4.0, maxX: 4.0, minZ: -3.45, maxZ: 8.5, minY: 0.25, maxY: 4.8 },
    anchors: {
      ground: groundAnchor,
      bed: bedAnchor,
      desk: deskAnchor,
      slots,
    },
    update,
    dispose,
  };
}

/**
 * Builds the `street` outdoor scene (3+ depth layers, NO indoor walls,
 * open sky + clouds + distant hills/rooftops + horizon fog + school gate + bench anchor).
 */
export function buildStreetScene(THREE, opts = {}) {
  const disableTextures = Boolean(opts.disableTextures);
  const group = new THREE.Group();
  group.name = "scene_street";

  const textures = [];
  const materials = [];
  const trackMat = (m) => {
    materials.push(m);
    return m;
  };

  const outlineMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0x222633, side: THREE.BackSide }),
  );
  const cloudMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const hillFarMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8cc98f, roughness: 0.95 }));
  const hillNearMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6eb878, roughness: 0.92 }));
  const roadMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b5362, roughness: 0.92 }));
  const stripeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf8f9fb }));
  const curbMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc2bcb3, roughness: 0.88 }));
  const grassMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x68b96a, roughness: 0.92 }));
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8d5b3c, roughness: 0.85 }));
  const foliageMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4ca75a, roughness: 0.82 }));
  const foliageLightMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x67c06f, roughness: 0.82 }));
  const brickMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd96c4a, roughness: 0.82 }));
  const benchWoodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc88247, roughness: 0.75 }));
  const ironMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2b313f, roughness: 0.52, metalness: 0.35 }));
  const houseColors = [0xffdcb8, 0xd8f0e1, 0xffe8a3];
  const roofColors = [0xe46747, 0x3b78b8, 0xd98038];

  const sidewalkTex = makeSidewalkTexture(THREE, disableTextures);
  if (sidewalkTex) textures.push(sidewalkTex);
  const sidewalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: sidewalkTex ? 0xffffff : 0xdfd8ce,
      map: sidewalkTex,
      roughness: 0.9,
    }),
  );

  // --- LAYER 1: Distant Sky, Sun, Fluffy Clouds & Rolling Hills (NO indoor walls!) ---
  const layerBg = new THREE.Group();
  layerBg.name = "layer1_background";
  group.add(layerBg);

  // Warm sun disc high in morning sky
  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1.4, 24),
    trackMat(new THREE.MeshBasicMaterial({ color: 0xfff3b8 })),
  );
  sunDisc.position.set(5.2, 8.8, -24);
  layerBg.add(sunDisc);

  // Fluffy cartoon clouds
  const clouds = [];
  const cloudConfigs = [
    { x: -5.5, y: 7.4, z: -20, s: 1.2 },
    { x: 1.2, y: 8.2, z: -22, s: 1.45 },
    { x: 6.4, y: 6.8, z: -18, s: 1.05 },
  ];
  for (const cfg of cloudConfigs) {
    const cg = new THREE.Group();
    cg.position.set(cfg.x, cfg.y, cfg.z);
    for (const [ox, oy, r] of [
      [-0.75, 0, 0.58],
      [0, 0.25, 0.78],
      [0.82, 0.04, 0.56],
    ]) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r * cfg.s, 14, 10), cloudMat);
      puff.position.set(ox * cfg.s, oy * cfg.s, 0);
      cg.add(puff);
    }
    cg.userData.baseX = cfg.x;
    clouds.push(cg);
    layerBg.add(cg);
  }

  // Rolling distant green hills across the horizon
  for (const [hx, hz, rx, ry, mat] of [
    [-9.5, -19, 8.5, 3.6, hillFarMat],
    [0.5, -21, 10.5, 4.4, hillFarMat],
    [10.0, -18, 8.0, 3.5, hillNearMat],
    [-4.2, -15, 7.2, 2.5, hillNearMat],
  ]) {
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 14), mat);
    hill.scale.set(rx, ry, 3.2);
    hill.position.set(hx, -0.5, hz);
    layerBg.add(hill);
  }

  // Distant lawn behind buildings
  const farGround = new THREE.Mesh(new THREE.PlaneGeometry(54, 34), grassMat);
  farGround.rotation.x = -Math.PI / 2;
  farGround.position.set(0, -0.14, -12);
  layerBg.add(farGround);

  // --- LAYER 2: Midground (asphalt street, crosswalk, school gate, colorful houses, trees, lamps) ---
  const layerMg = new THREE.Group();
  layerMg.name = "layer2_midground";
  group.add(layerMg);

  // Asphalt street strip behind sidewalk
  const road = new THREE.Mesh(new THREE.PlaneGeometry(40, 4.4), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, -0.09, -3.5);
  road.receiveShadow = true;
  layerMg.add(road);

  // Crisp white crosswalk stripes
  for (let i = -3; i <= 3; i += 1) {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 2.4), stripeMat);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(i * 1.05, -0.085, -3.4);
    layerMg.add(stripe);
  }

  // School gate centered across the street (matches story context!)
  const gateGroup = new THREE.Group();
  gateGroup.name = "prop_school_gate";
  gateGroup.position.set(0, -0.09, -6.5);

  for (const px of [-2.1, 2.1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 3.1, 0.68), brickMat);
    pillar.position.set(px, 1.55, 0);
    pillar.castShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.18, 0.84), curbMat);
    cap.position.set(px, 3.15, 0);
    gateGroup.add(pillar, cap);
  }

  const signTex = makeSchoolSignTexture(THREE, disableTextures);
  if (signTex) textures.push(signTex);
  const signMat = trackMat(
    new THREE.MeshBasicMaterial({ color: signTex ? 0xffffff : 0x24477b, map: signTex }),
  );
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.92, 0.24), signMat);
  signBoard.position.set(0, 3.35, 0);
  gateGroup.add(signBoard);

  // Decorative iron fence bars
  for (let gx = -1.65; gx <= 1.65; gx += 0.33) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.9, 8), ironMat);
    bar.position.set(gx, 0.95, 0);
    gateGroup.add(bar);
  }
  layerMg.add(gateGroup);

  // Colorful cartoon houses flanking the school gate
  const houseSpecs = [
    { x: -5.4, z: -7.4, w: 3.1, h: 3.0, ci: 0 },
    { x: 5.5, z: -7.2, w: 3.2, h: 3.2, ci: 1 },
    { x: -9.0, z: -8.2, w: 2.9, h: 2.8, ci: 2 },
  ];
  for (const hs of houseSpecs) {
    const hg = new THREE.Group();
    hg.position.set(hs.x, -0.09, hs.z);
    const bodyMat = trackMat(new THREE.MeshStandardMaterial({ color: houseColors[hs.ci], roughness: 0.86 }));
    const rMat = trackMat(new THREE.MeshStandardMaterial({ color: roofColors[hs.ci], roughness: 0.78 }));
    const body = new THREE.Mesh(new THREE.BoxGeometry(hs.w, hs.h, 2.5), bodyMat);
    body.position.y = hs.h * 0.5;
    body.castShadow = true;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(hs.w * 0.76, 1.35, 4), rMat);
    roof.position.y = hs.h + 0.67;
    roof.rotation.y = Math.PI / 4;
    const winL = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), trackMat(new THREE.MeshBasicMaterial({ color: 0x99d5ff })));
    winL.position.set(-0.65, hs.h * 0.6, 1.26);
    const winR = winL.clone();
    winR.position.x = 0.65;
    hg.add(body, roof, winL, winR);
    layerMg.add(hg);
  }

  // Lush cartoon trees lining the far curb
  const treePositions = [-3.6, -1.6, 3.6, 6.2];
  for (let i = 0; i < treePositions.length; i += 1) {
    const tx = treePositions[i];
    const tg = new THREE.Group();
    tg.position.set(tx, -0.09, -5.85);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.55, 10), trunkMat);
    trunk.position.y = 0.78;
    trunk.castShadow = true;
    const crown1 = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 12), i % 2 === 0 ? foliageMat : foliageLightMat);
    crown1.position.set(0, 2.05, 0);
    crown1.castShadow = true;
    const crown2 = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 10), foliageLightMat);
    crown2.position.set(0.45, 1.82, 0.25);
    const crown3 = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), foliageMat);
    crown3.position.set(-0.42, 1.88, -0.15);
    tg.add(trunk, crown1, crown2, crown3);
    layerMg.add(tg);
  }

  // Street lamp near sidewalk edge
  const lampGroup = new THREE.Group();
  lampGroup.position.set(-2.55, 0, -1.15);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 3.6, 10), ironMat);
  pole.position.y = 1.8;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.06), ironMat);
  arm.position.set(0.24, 3.55, 0);
  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 12, 10),
    trackMat(new THREE.MeshBasicMaterial({ color: 0xfff5c7 })),
  );
  globe.position.set(0.46, 3.44, 0);
  lampGroup.add(pole, arm, globe);
  layerMg.add(lampGroup);

  // --- LAYER 3: Foreground Sidewalk (top flush at y = 0.000), Bench Anchor & Flower Planters ---
  const layerFg = new THREE.Group();
  layerFg.name = "layer3_foreground";
  group.add(layerFg);

  // Sidewalk top surface sits strictly at y = 0.000 so grounded shoes touch perfectly!
  const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(36, 0.14, 5.2), sidewalkMat);
  sidewalk.position.set(0, -0.07, 1.25);
  sidewalk.receiveShadow = true;
  layerFg.add(sidewalk);

  const curb = new THREE.Mesh(new THREE.BoxGeometry(36, 0.16, 0.22), curbMat);
  curb.position.set(0, -0.08, -1.35);
  curb.receiveShadow = true;
  layerFg.add(curb);

  // Wooden park bench with explicit `bench` anchor (Section 7)
  const benchGroup = new THREE.Group();
  benchGroup.name = "prop_bench";
  benchGroup.position.set(1.85, 0, -0.82);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.08, 0.48), benchWoodMat);
  seat.position.set(0, 0.46, 0);
  seat.castShadow = true;
  seat.receiveShadow = true;
  createOutline(THREE, seat, outlineMat, 1.02);
  const backrest = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.36, 0.07), benchWoodMat);
  backrest.position.set(0, 0.78, -0.22);
  backrest.rotation.x = -0.14;
  backrest.castShadow = true;
  benchGroup.add(seat, backrest);

  for (const bx of [-0.58, 0.58]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.46, 0.44), ironMat);
    leg.position.set(bx, 0.23, 0);
    benchGroup.add(leg);
  }

  const benchAnchor = new THREE.Object3D();
  benchAnchor.name = "anchor_bench";
  benchAnchor.position.set(0, 0.50, 0.18);
  benchGroup.add(benchAnchor);
  layerFg.add(benchGroup);

  // Bright flower planter box on left edge of sidewalk
  const planter = new THREE.Group();
  planter.position.set(-2.25, 0, -0.85);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.34, 0.42), brickMat);
  box.position.y = 0.17;
  box.castShadow = true;
  const bush = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), foliageLightMat);
  bush.scale.set(1.45, 0.72, 0.8);
  bush.position.set(0, 0.42, 0);
  planter.add(box, bush);
  layerFg.add(planter);

  const groundAnchor = new THREE.Object3D();
  groundAnchor.name = "anchor_ground";
  groundAnchor.position.set(0, 0, 0.25);
  layerFg.add(groundAnchor);

  const slots = {
    left: { x: -0.54, y: 0, z: 0.25 },
    center: { x: 0, y: 0, z: 0.25 },
    right: { x: 0.54, y: 0, z: 0.25 },
  };

  function update(timeSec) {
    // Gentle deterministic cloud drift
    for (let i = 0; i < clouds.length; i += 1) {
      const c = clouds[i];
      c.position.x = c.userData.baseX + Math.sin(timeSec * 0.18 + i) * 0.65;
    }
  }

  function dispose() {
    group.traverse((obj) => {
      if (obj.isMesh && obj.geometry) obj.geometry.dispose();
    });
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
  }

  return {
    id: "street",
    group,
    isOutdoor: true,
    layerCount: 3,
    layers: [layerBg, layerMg, layerFg],
    backgroundColor: 0x9ed8ff,
    fog: new THREE.Fog(0xc9e8ff, 16, 42),
    wallBounds: null,
    anchors: {
      ground: groundAnchor,
      bench: benchAnchor,
      slots,
    },
    update,
    dispose,
  };
}

export function buildSceneById(THREE, sceneId, opts = {}) {
  if (sceneId === "bedroom") return buildBedroomScene(THREE, opts);
  if (sceneId === "street") return buildStreetScene(THREE, opts);
  throw new Error(`Unknown cartoon-3d scene '${sceneId}'`);
}
