import {
  BackSide, BoxGeometry, CanvasTexture, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, OrthographicCamera, Quaternion, Scene,
  SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer
} from "three";

const faceOrder = [2, 5, 1, 6, 3, 4];

function createFaceMaterial(sheet, face) {
  const size = sheet.height;
  const surface = document.createElement("canvas");
  surface.width = surface.height = size;
  surface.getContext("2d").drawImage(sheet, (face - 1) * size, 0, size, size, 0, 0, size, size);

  const map = new CanvasTexture(surface);
  map.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map, bumpMap: map, bumpScale: .0028, roughness: 1 });
}

function makeClayGeometry() {
  const size = .67;
  const halfSize = size / 2;
  const radius = .104;
  const geometry = new BoxGeometry(size, size, size, 16, 16, 16);
  const { position, normal } = geometry.attributes;
  const point = new Vector3();
  const core = new Vector3();
  const direction = new Vector3();
  const seams = new Map();

  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const { x, y, z } = point;
    const sideCount = [x, y, z].filter(value => Math.abs(value) >= halfSize - .0001).length;
    if (sideCount > 1) {
      const key = point.toArray().map(value => Math.round(value * 10000)).join(",");
      if (!seams.has(key)) seams.set(key, []);
      seams.get(key).push(i);
    }

    core.copy(point).clampScalar(radius - halfSize, halfSize - radius);
    direction.copy(point).sub(core).normalize();
    const crown = .008 * (1.5 - .5 * point.lengthSq() / (halfSize * halfSize));
    const kneading = .006 * Math.sin(10 * x + 5 * y - 7 * z) * Math.cos(7 * y + 9 * z) +
      .003 * Math.sin(17 * x - 11 * y + 8 * z);
    core.addScaledVector(direction, radius + crown + kneading);
    position.setXYZ(i, core.x, core.y, core.z);
  }

  geometry.computeVertexNormals();
  // Three keeps a copy of each seam vertex for each adjacent texture.
  for (const indices of seams.values()) {
    direction.set(0, 0, 0);
    for (const index of indices) direction.add(point.fromBufferAttribute(normal, index));
    direction.normalize();
    for (const index of indices) normal.setXYZ(index, direction.x, direction.y, direction.z);
  }
  return geometry;
}

export async function createDiceScene(canvas) {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true, failIfMajorPerformanceCaveat: true });
  if (!context) return null;
  const rendererInfo = context.getExtension("WEBGL_debug_renderer_info");
  const rendererName = rendererInfo && context.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL);
  if (/swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render driver/i.test(rendererName)) return null;
  const texture = await new TextureLoader().loadAsync(new URL("./clay-die-faces.webp", import.meta.url).href);
  const die = new Mesh(makeClayGeometry(), faceOrder.map(face => createFaceMaterial(texture.image, face)));
  const neonLayers = [
    { scale: 1.32, color: 0x008fff, intensity: .08 },
    { scale: 1.24, color: 0x009dff, intensity: .13 },
    { scale: 1.17, color: 0x00b8ff, intensity: .23 },
    { scale: 1.11, color: 0x00d7fa, intensity: .48 },
    { scale: 1.065, color: 0x55e2ff, intensity: .96 }
  ].map(({ scale, color, intensity }, index) => {
    const material = new MeshBasicMaterial({
      side: BackSide, color, toneMapped: false, transparent: true, depthWrite: false
    });
    const mesh = new Mesh(die.geometry, material);
    mesh.scale.setScalar(scale);
    mesh.renderOrder = index + 1;
    die.add(mesh);
    return { mesh, intensity };
  });
  texture.dispose();
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setClearColor(0, 0);

  const scene = new Scene();
  // Match the square canvas on both axes to preserve the shape of the cube.
  const camera = new OrthographicCamera(-.68, .68, .68, -.68, .1, 40);
  camera.position.set(0, 15, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const light = new DirectionalLight(0xfffcf7, 1.65);
  light.position.set(-4, 8, 2);
  scene.add(new HemisphereLight(0xfffdf9, 0xc6bac1, 1.6), light, die);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
  renderer.setSize(104, 104, false);
  await renderer.compileAsync(scene, camera);
  setGlow(0);
  for (const material of die.material) renderer.initTexture(material.map);
  const nextRotation = new Quaternion();
  let blinkTimer;
  let blinkStarted;

  function draw() {
    renderer.render(scene, camera);
  }

  function setGlow(strength) {
    for (const { mesh, intensity } of neonLayers) {
      mesh.visible = strength > 0;
      mesh.material.opacity = strength * intensity;
    }
  }

  function clearHighlight() {
    clearTimeout(blinkTimer);
    blinkTimer = undefined;
    setGlow(0);
  }

  function blinkOutline() {
    if (canvas.hidden || context.isContextLost()) {
      clearHighlight();
      return;
    }
    if (document.hidden) {
      blinkTimer = setTimeout(blinkOutline, 250);
      return;
    }
    const phase = (performance.now() - blinkStarted) * 2 * Math.PI / 1500;
    setGlow(.53 + .47 * Math.cos(phase));
    try {
      draw();
    } catch {
      clearHighlight();
      return;
    }
    blinkTimer = setTimeout(blinkOutline, 34);
  }

  return {
    get available() { return !context.isContextLost(); },
    clearHighlight,

    show(pose, active) {
      if (!active) clearHighlight();
      else if (blinkTimer === undefined) {
        blinkStarted = performance.now();
        setGlow(1);
        blinkTimer = setTimeout(blinkOutline, 34);
      }
      die.quaternion.fromArray(pose, 3).normalize();
      try {
        draw();
        return true;
      } catch {
        clearHighlight();
        return false;
      }
    },

    play(poses, animation, signal) {
      clearHighlight();
      return new Promise(resolve => {
        let request;
        const duration = animation.effect.getTiming().duration;

        function finish(completed) {
          cancelAnimationFrame(request);
          signal.removeEventListener("abort", abort);
          resolve(completed);
        }

        function abort() { finish(false); }

        function tick() {
          if (context.isContextLost()) return finish(false);
          const progress = Math.max(0, Math.min(1, (animation.currentTime ?? 0) / duration));
          const sample = progress * (poses.length - 1);
          const index = Math.floor(sample);
          const start = poses[index];
          const end = poses[Math.min(index + 1, poses.length - 1)];
          die.quaternion.fromArray(start, 3).normalize()
            .slerp(nextRotation.fromArray(end, 3).normalize(), sample - index);
          try {
            draw();
          } catch {
            return finish(false);
          }
          if (progress === 1) finish(true);
          else request = requestAnimationFrame(tick);
        }

        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
        else {
          animation.finished.then(() => finish(true), abort);
          tick();
        }
      });
    }
  };
}
