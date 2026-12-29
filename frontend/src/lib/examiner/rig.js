import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import female from './female.glb?url';
import male from './male.glb?url';

// Adapted from shenzhen-jobs-app/interview/rig.js. Keep the original model-specific
// bone aliases, facial morphs, arm rest poses, lighting and speech timing.

const aliases = {
  head: ['head', '頭', 'j_bip_c_head'],
  neck: ['neck', '首', 'j_bip_c_neck', 'NeckTwist01'],
  chest: ['chest', 'upperchest', 'spine2', '上半身2', 'j_bip_c_chest', 'Spine02'],
  jaw: ['jaw', 'chin', '下あご', '顎', 'JawRoot'],
  leftEye: ['leftEye', 'eyeL', '左目', 'j_adj_l_faceeye', '目.L', 'L_Eye'],
  rightEye: ['rightEye', 'eyeR', '右目', 'j_adj_r_faceeye', '目.R', 'R_Eye'],
  leftClavicle: ['L_Clavicle'],
  rightClavicle: ['R_Clavicle'],
  leftArm: ['腕.L', 'L_Upperarm'],
  rightArm: ['腕.R', 'R_Upperarm'],
};
const expressions = {
  open: ['jawOpen', 'mouthOpen', 'viseme_aa', 'aa', 'あ', 'a', 'fcl_mth_a'],
  round: ['mouthPucker', 'mouthFunnel', 'viseme_O', 'お', 'oh', 'o', 'fcl_mth_o'],
  blink: ['eyeBlinkLeft', 'eyeBlinkRight', 'eyesClosed', 'blink', 'まばたき', 'fcl_eye_close'],
  brows: ['browOuterUpLeft', 'browOuterUpRight', 'browInnerUp', '眉上', '上', 'fcl_brw_surprised'],
  frown: ['browDownLeft', 'browDownRight', '困る', 'fcl_brw_angry'],
  smile: ['mouthSmile', 'mouthSmileLeft', 'mouthSmileRight', 'にこり', '笑い', 'fcl_mth_joy'],
};
const clean = (name) =>
  name
    .toLowerCase()
    .replace(/^mixamorig\d*/, '')
    .replace(/[_.:\s-]/g, '');
const clamp = (x) => Math.min(1, Math.max(0, x));

export function bindRig(root, avatar) {
  const bones = {};
  const shapes = {};
  const neutral = new Map();
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if (node.isBone) {
      for (const [part, names] of Object.entries(aliases)) {
        if (!bones[part] && names.some((n) => clean(n) === clean(node.name))) {
          bones[part] = node;
          const world = node.getWorldQuaternion(new T.Quaternion());
          neutral.set(node, { local: node.quaternion.clone(), world, inverse: world.clone().invert() });
        }
      }
    }
    for (const [name, index] of Object.entries(node.morphTargetDictionary || {})) {
      for (const [part, names] of Object.entries(expressions)) {
        if (names.some((n) => clean(n) === clean(name))) {
          (shapes[part] ||= []).push({ mesh: node, index });
        }
      }
    }
  });
  function rotate(part, x, y = 0, z = 0) {
    const bone = bones[part];
    if (!bone) return;
    // FBX and MMD bones have different local axes. Map viewer-space motion
    // through each bone's resting frame, retaining inherited parent motion.
    const rest = neutral.get(bone);
    const turn = new T.Quaternion().setFromEuler(new T.Euler(x, y, z));
    bone.quaternion.copy(rest.local).multiply(rest.inverse).multiply(turn).multiply(rest.world);
  }
  if (avatar) {
    // Upper arms inherit the slope of the clavicles. Keep the elbows loose.
    const shoulderSlope = avatar === 'male' ? T.MathUtils.degToRad(16) : 0;
    const armDrop = (avatar === 'male' ? T.MathUtils.degToRad(51) : 0.68) - shoulderSlope;
    rotate('leftClavicle', 0, 0, -shoulderSlope);
    rotate('rightClavicle', 0, 0, shoulderSlope);
    rotate('leftArm', 0, 0, -armDrop);
    rotate('rightArm', 0, 0, armDrop);
  }
  function morph(part, value) {
    for (const { mesh, index } of shapes[part] || []) mesh.morphTargetInfluences[index] = clamp(value);
  }
  function pose({
    yaw = 0,
    nod = 0,
    gaze = 0,
    blink = 0,
    brows = 0,
    open = 0,
    round = 0,
    smile = 0,
    breath = 0,
  }) {
    rotate('chest', breath * 0.012);
    rotate('neck', nod * 0.075, yaw * 0.12);
    rotate('head', nod * 0.21, yaw * 0.34, yaw * 0.025);
    const look = gaze * (avatar === 'female' ? 0.14 : 0.21) * (1 - blink);
    rotate('leftEye', 0, look);
    rotate('rightEye', 0, look);
    rotate('jaw', open * 0.17 + round * 0.035);
    morph('open', open * (1 - 0.62 * round));
    morph('round', round);
    morph('blink', blink);
    morph('smile', smile);
    morph('brows', brows);
    morph('frown', -brows);
  }
  const supports = {
    yaw: bones.head || bones.neck,
    nod: bones.head || bones.neck,
    gaze: bones.leftEye || bones.rightEye,
    open: shapes.open || bones.jaw,
    round: shapes.round,
    blink: shapes.blink,
    brows: shapes.brows || shapes.frown,
    smile: shapes.smile,
  };
  return { pose, supports, bones, shapes };
}

function dispose(root) {
  const textures = new Set();
  root.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry.dispose();
    node.skeleton?.dispose();
    for (const mat of [node.material].flat()) {
      for (const map of Object.values(mat)) if (map?.isTexture) textures.add(map);
      mat.dispose();
    }
  });
  for (const map of textures) {
    map.dispose();
    map.image?.close?.();
  }
}

export async function loadRig(canvas, avatar, signal) {
  const response = await fetch(avatar === 'female' ? female : male, {
    signal,
    mode: 'same-origin',
    credentials: 'same-origin',
    redirect: 'error',
  });
  if (!response.ok) throw Error('Examiner model unavailable');
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  const manager = new T.LoadingManager();
  manager.setURLModifier((url) => {
    if (!url.startsWith('blob:')) throw Error('Only embedded GLB content is supported');
    return url;
  });
  const loader = new GLTFLoader(manager);
  const { scene: root } = await loader.parseAsync(bytes, '');
  if (signal.aborted) {
    dispose(root);
    signal.throwIfAborted();
  }
  const binding = bindRig(root, avatar);
  if (!Object.values(binding.supports).some(Boolean)) {
    dispose(root);
    throw Error('Unsupported skeleton');
  }
  root.traverse((node) => {
    if (!node.isMesh) return;
    node.frustumCulled = false;
    const mat = node.material;
    if (avatar === 'female') {
      // The source flags even solid facial meshes as transparent.
      mat.transparent = false;
      mat.depthWrite = true;
      mat.alphaTest = 0.45;
      mat.roughness = 1;
      mat.metalness = 0;
      mat.emissive.copy(mat.color).multiplyScalar(0.16);
      mat.emissiveMap = mat.map;
    } else if (mat.name === 'Std_Tongue') {
      mat.color.multiplyScalar(0.32);
    } else if (mat.name.startsWith('Classic_Taper') || mat.name === 'Std_Eyelash') {
      mat.transparent = false;
      mat.depthWrite = true;
      mat.alphaTest = 0.36;
      mat.side = T.DoubleSide;
    }
  });
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (error) {
    dispose(root);
    throw error;
  }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new T.Scene();
  const soft = avatar === 'female';
  scene.add(root, new T.HemisphereLight(0xfffaff, 0xf3edfa, soft ? 1.58 : 1.37));
  function light(x, y, z, color, strength) {
    const source = new T.DirectionalLight(color, strength);
    source.position.set(x, y, z);
    scene.add(source);
  }
  light(-3, 5, 4, 0xfff6ef, soft ? 0.86 : 1.83);
  light(4, 1, 3, 0xcceaff, soft ? 0.48 : 0.92);
  light(1, 3, -4, 0xfffbed, soft ? 0.93 : 1.95);
  const camera = new T.PerspectiveCamera(26, 1, 0.01, 100);
  const target = new T.Vector3(0, avatar === 'female' ? 1.232 : 1.59, 0.055);
  const extent = avatar === 'female' ? 0.565 : 0.57;
  function resize() {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    const distance = extent / (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, camera.aspect));
    camera.near = distance / 8;
    camera.far = distance * 20;
    camera.position.copy(target);
    camera.position.z += distance;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  let speaking = false;
  let demoUntil = 0;
  let pulse = 0;
  let roundVowel = false;
  let lastFrame = 0;
  const manual = {};
  renderer.setAnimationLoop((ms) => {
    if (ms - lastFrame < 30 || document.hidden) return;
    lastFrame = ms;
    const t = ms / 1000;
    const talking = speaking || ms < demoUntil;
    const blink = Math.max(0, 1 - Math.abs((t % 4.37) - 2.15) / 0.12);
    const syllable = 0.5 + 0.5 * Math.sin(t * 25 + Math.sin(t * 12));
    const attack = clamp(1 - (ms - pulse) / 220);
    binding.pose({
      breath: Math.sin(t * 1.72),
      yaw: 0.064 * Math.sin(0.97 * t),
      nod: 0.05 * Math.sin(1.31 * t) + (talking ? 0.046 * Math.sin(4 * t) : 0),
      gaze: 0.12 * Math.sin(0.8 * t),
      blink,
      smile: talking ? 0.13 : 0.25,
      brows: talking ? 0.18 + 0.15 * Math.sin(t * 4) : 0.03,
      open: talking ? 0.12 + 0.58 * syllable + 0.12 * attack : 0,
      round: talking ? (attack && roundVowel ? 0.86 : 0.27 + 0.26 * Math.sin(9 * t)) : 0,
      ...manual,
    });
    renderer.render(scene, camera);
  });
  return {
    supports: Object.fromEntries(
      Object.entries(binding.supports).map(([name, target]) => [name, Boolean(target)]),
    ),
    manual,
    closeup(active) {
      camera.zoom = active ? 1.45 : 1;
      camera.setViewOffset(1000, 1000, 0, active ? -130 : 0, 1000, 1000);
      resize();
    },
    demo() {
      demoUntil = performance.now() + 3200;
    },
    reset() {
      demoUntil = 0;
      for (const key of Object.keys(manual)) delete manual[key];
    },
    talk(active) {
      speaking = active;
    },
    boundary(char) {
      pulse = performance.now();
      roundVowel = /[oOuU哦我过或说出如无主读]/.test(char);
    },
    dispose() {
      observer.disconnect();
      renderer.setAnimationLoop(null);
      dispose(root);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
