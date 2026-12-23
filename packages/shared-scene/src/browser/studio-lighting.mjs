import * as THREE from "three";

/**
 * Sets up a balanced 3-point cartoon studio lighting rig with warm key light,
 * cool hemisphere fill, gentle rim highlight, and optional RoomEnvironment PMREM
 * reflections + soft grounded contact shadow disc (threejs/SKILL.md Section 2 & 3).
 */
export function setupStudioLighting(scene, renderer, opts = {}) {
  const disposables = [];

  // Optional PMREM RoomEnvironment for crisp glossy highlights on eyes, nose, shoes
  if (opts.RoomEnvironment && renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new opts.RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = opts.environmentIntensity ?? 0.45;
    pmrem.dispose();
    disposables.push(() => envTex.dispose());
  }

  // Cool sky / warm ground hemisphere fill (never flat white ambient alone)
  const hemi = new THREE.HemisphereLight(0xeef5ff, 0xe8d5c0, opts.hemiIntensity ?? 0.95);
  hemi.position.set(0, 8, 0);
  scene.add(hemi);

  // Warm key directional light with tight orthographic shadow bounds
  const keyLight = new THREE.DirectionalLight(0xfff4e2, opts.keyIntensity ?? 1.45);
  keyLight.position.set(2.8, 4.4, 3.6);
  if (opts.enableShadows !== false) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 16;
    keyLight.shadow.camera.left = -2.5;
    keyLight.shadow.camera.right = 2.5;
    keyLight.shadow.camera.top = 2.8;
    keyLight.shadow.camera.bottom = -1.2;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  scene.add(keyLight);

  // Cool-neutral rim backlight separating silhouette cleanly from backdrop
  const rimLight = new THREE.DirectionalLight(0xdbeafe, opts.rimIntensity ?? 0.55);
  rimLight.position.set(-2.6, 3.0, -3.2);
  scene.add(rimLight);

  // Soft radial contact shadow disc directly beneath character at y = 0.002
  let contactShadow = null;
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
      grad.addColorStop(0, "rgba(27, 31, 39, 0.36)");
      grad.addColorStop(0.6, "rgba(27, 31, 39, 0.14)");
      grad.addColorStop(1, "rgba(27, 31, 39, 0.0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
      });
      const geo = new THREE.PlaneGeometry(1.15, 1.15);
      contactShadow = new THREE.Mesh(geo, mat);
      contactShadow.rotation.x = -Math.PI / 2;
      contactShadow.position.y = 0.002;
      scene.add(contactShadow);
      disposables.push(() => {
        geo.dispose();
        mat.dispose();
        tex.dispose();
      });
    }
  }

  return {
    hemi,
    keyLight,
    rimLight,
    contactShadow,
    dispose() {
      for (const fn of disposables) fn();
    },
  };
}
