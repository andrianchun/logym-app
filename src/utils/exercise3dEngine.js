import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { clone as cloneSkinnedScene, retargetClip } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { computeTempoFrame, easeOutCubic } from './tempoEngine.js';

const baseGltfCache = new Map();
const animClipCache = new Map();
const MAX_GLTF_CACHE = 8;
const sharedLoader = new GLTFLoader();

class AssetUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AssetUnavailableError';
  }
}

const isGlbMagicValid = (buffer) => {
  if (!buffer || buffer.byteLength < 12) return false;
  const view = new Uint8Array(buffer, 0, 4);
  return view[0] === 0x67 && view[1] === 0x6c && view[2] === 0x54 && view[3] === 0x46;
};

const fetchAndParseGlb = async (url) => {
  if (!url) throw new AssetUnavailableError('Missing GLB URL');
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new AssetUnavailableError(`HTTP ${res.status}`);
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) throw new AssetUnavailableError('SPA HTML fallback');
  const buf = await res.arrayBuffer();
  if (!isGlbMagicValid(buf)) throw new AssetUnavailableError('Invalid GLB header');
  return new Promise((resolve, reject) => {
    sharedLoader.parse(
      buf,
      '',
      (gltf) => resolve(gltf),
      (err) => reject(err || new AssetUnavailableError('GLB parse failed'))
    );
  });
};

const markSharedCacheResources = (root) => {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.userData = { ...(obj.geometry.userData || {}), _sharedCacheResource: true };
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (!m) return;
        m.userData = { ...(m.userData || {}), _sharedCacheResource: true };
        ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].forEach((k) => {
          if (m[k]) m[k].userData = { ...(m[k].userData || {}), _sharedCacheResource: true };
        });
      });
    }
  });
};

const loadBaseGltfOnce = async (url) => {
  if (!baseGltfCache.has(url)) {
    const p = fetchAndParseGlb(url).then((gltf) => {
      markSharedCacheResources(gltf?.scene);
      return gltf;
    }).catch((err) => {
      baseGltfCache.delete(url);
      throw err;
    });
    baseGltfCache.set(url, p);
    while (baseGltfCache.size > MAX_GLTF_CACHE) {
      const oldestKey = baseGltfCache.keys().next().value;
      baseGltfCache.delete(oldestKey);
    }
  }
  return baseGltfCache.get(url);
};

const loadAnimGltfOnce = async (url) => {
  if (!animClipCache.has(url)) {
    const p = fetchAndParseGlb(url).catch((err) => {
      animClipCache.delete(url);
      throw err;
    });
    animClipCache.set(url, p);
    while (animClipCache.size > MAX_GLTF_CACHE) {
      const oldestKey = animClipCache.keys().next().value;
      animClipCache.delete(oldestKey);
    }
  }
  return animClipCache.get(url);
};

const findBone = (root, candidates = []) => {
  if (!root) return null;
  let found = null;
  const lowerCandidates = candidates.map((c) => c.toLowerCase());
  root.traverse((obj) => {
    if (found) return;
    const name = (obj.name || '').toLowerCase();
    if (!name) return;
    if (lowerCandidates.some((c) => name === c || name.endsWith(`:${c}`) || name.endsWith(`_${c}`))) {
      found = obj;
    }
  });
  return found;
};

const createGymProp = (propType, isGhost = false) => {
  const group = new THREE.Group();
  group.name = `prop_${propType}`;

  const metalMat = isGhost
    ? new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    : new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        metalness: 0.78,
        roughness: 0.25,
      });

  const plateMat = isGhost
    ? new THREE.MeshBasicMaterial({
        color: 0x0ea5e9,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      })
    : new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.35,
        roughness: 0.55,
      });

  const accentMat = isGhost
    ? metalMat
    : new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        metalness: 0.4,
        roughness: 0.4,
      });

  if (propType === 'barbell') {
    const barGeo = new THREE.CylinderGeometry(0.015, 0.015, 1.72, 14);
    barGeo.rotateZ(Math.PI / 2);
    group.add(new THREE.Mesh(barGeo, metalMat));

    const plateGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.04, 20);
    plateGeo.rotateZ(Math.PI / 2);
    const ringGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.05, 14);
    ringGeo.rotateZ(Math.PI / 2);

    [-0.72, 0.72].forEach((x) => {
      const plate = new THREE.Mesh(plateGeo, plateMat);
      plate.position.x = x;
      group.add(plate);

      const collar = new THREE.Mesh(ringGeo, accentMat);
      collar.position.x = x > 0 ? x - 0.06 : x + 0.06;
      group.add(collar);
    });
  } else if (propType === 'dumbbell') {
    const handleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.26, 12);
    handleGeo.rotateZ(Math.PI / 2);
    group.add(new THREE.Mesh(handleGeo, metalMat));

    const headGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.055, 10);
    headGeo.rotateZ(Math.PI / 2);
    [-0.1, 0.1].forEach((x) => {
      const head = new THREE.Mesh(headGeo, plateMat);
      head.position.x = x;
      group.add(head);
    });
  }

  return group;
};

const applyGhostMaterial = (root) => {
  const ghostMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  root.traverse((obj) => {
    if (obj.isMesh) {
      if (obj.material && obj.material !== ghostMat && !obj.material.userData?._sharedCacheResource && typeof obj.material.dispose === 'function') {
        obj.material.dispose();
      }
      obj.material = ghostMat;
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });
};

const UP_VEC = new THREE.Vector3(0, 1, 0);

const orientLimbBetween = (mesh, pA, pB, radiusScale = 1) => {
  const dir = new THREE.Vector3().subVectors(pB, pA);
  const len = dir.length();
  if (len < 0.001) return;
  mesh.position.copy(pA).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(UP_VEC, dir.normalize());
  mesh.scale.set(radiusScale, len, radiusScale);
};

const buildProceduralRig = (propType, isGhost) => {
  const root = new THREE.Group();
  root.name = 'procedural_coach_rig';

  const bodyMat = isGhost
    ? new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    : new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.25,
        roughness: 0.5,
      });

  const jointMat = isGhost
    ? bodyMat
    : new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        metalness: 0.35,
        roughness: 0.3,
        emissive: 0x0284c7,
        emissiveIntensity: 0.25,
      });

  const headMat = isGhost
    ? bodyMat
    : new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        metalness: 0.2,
        roughness: 0.45,
      });

  const unitLimbGeo = new THREE.CylinderGeometry(0.042, 0.036, 1, 12);
  const jointGeo = new THREE.SphereGeometry(0.046, 12, 12);
  const footGeo = new THREE.BoxGeometry(0.09, 0.055, 0.19);
  const headGeo = new THREE.SphereGeometry(0.11, 16, 16);

  const makeLimb = (name) => {
    const m = new THREE.Mesh(unitLimbGeo, bodyMat);
    m.name = name;
    m.castShadow = !isGhost;
    root.add(m);
    return m;
  };
  const makeJoint = (name, scale = 1) => {
    const m = new THREE.Mesh(jointGeo, jointMat);
    m.name = name;
    m.scale.setScalar(scale);
    root.add(m);
    return m;
  };

  const parts = {
    torso: makeLimb('torso'),
    neck: makeLimb('neck'),
    head: new THREE.Mesh(headGeo, headMat),
    pelvisBar: makeLimb('pelvisBar'),
    shoulderBar: makeLimb('shoulderBar'),
    lUpperArm: makeLimb('lUpperArm'),
    lForearm: makeLimb('lForearm'),
    rUpperArm: makeLimb('rUpperArm'),
    rForearm: makeLimb('rForearm'),
    lThigh: makeLimb('lThigh'),
    lShin: makeLimb('lShin'),
    rThigh: makeLimb('rThigh'),
    rShin: makeLimb('rShin'),
    lFoot: new THREE.Mesh(footGeo, bodyMat),
    rFoot: new THREE.Mesh(footGeo, bodyMat),
    joints: {
      pelvis: makeJoint('pelvis', 1.15),
      chest: makeJoint('chest', 1.15),
      lShoulder: makeJoint('lShoulder', 1.05),
      rShoulder: makeJoint('rShoulder', 1.05),
      lElbow: makeJoint('lElbow', 0.88),
      rElbow: makeJoint('rElbow', 0.88),
      lHand: makeJoint('lHand', 0.78),
      rHand: makeJoint('rHand', 0.78),
      lHip: makeJoint('lHip', 1.1),
      rHip: makeJoint('rHip', 1.1),
      lKnee: makeJoint('lKnee', 0.95),
      rKnee: makeJoint('rKnee', 0.95),
      lAnkle: makeJoint('lAnkle', 0.82),
      rAnkle: makeJoint('rAnkle', 0.82),
    },
    anchors: {
      backBar: new THREE.Group(),
      lHand: new THREE.Group(),
      rHand: new THREE.Group(),
    },
  };

  root.add(parts.head, parts.lFoot, parts.rFoot, parts.anchors.backBar, parts.anchors.lHand, parts.anchors.rHand);

  if (propType === 'barbell') {
    parts.anchors.backBar.add(createGymProp('barbell', isGhost));
  } else if (propType === 'dumbbell') {
    parts.anchors.lHand.add(createGymProp('dumbbell', isGhost));
    parts.anchors.rHand.add(createGymProp('dumbbell', isGhost));
  }

  return { root, parts };
};

const updateProceduralPose = (parts, exerciseKey, repProgress) => {
  const p = Math.min(1, Math.max(0, repProgress));
  const footY = 0.028;
  const ankleY = 0.06;
  const shinLen = 0.42;
  const thighLen = 0.42;
  const torsoLen = 0.48;
  const upperArmLen = 0.28;
  const forearmLen = 0.26;

  let lAnkle, rAnkle, lKnee, rKnee, hipCenter, shoulderCenter, headPos;
  let lElbow, rElbow, lHand, rHand;

  if (exerciseKey === 'split_squat') {
    // Staggered stance grounded on y = 0 (front leg +Z, rear leg -Z)
    const drop = p * 0.34;
    const frontKneeFwd = 0.04 + p * 0.14;
    const rearKneeDrop = 0.44 - p * 0.34;

    lAnkle = new THREE.Vector3(0.11, ankleY, 0.34);
    rAnkle = new THREE.Vector3(-0.11, ankleY + p * 0.05, -0.44);

    const frontShinAngle = Math.atan2(frontKneeFwd, shinLen);
    lKnee = new THREE.Vector3(
      0.11,
      ankleY + Math.cos(frontShinAngle) * shinLen,
      0.34 + frontKneeFwd
    );

    const hipZ = -0.02 - p * 0.03;
    const dxF = lKnee.z - hipZ;
    const dyF = Math.sqrt(Math.max(0.04, thighLen * thighLen - dxF * dxF));
    const hipY = Math.max(0.46, Math.min(0.88, lKnee.y + dyF - drop * 0.12));

    hipCenter = new THREE.Vector3(0, hipY, hipZ);
    rKnee = new THREE.Vector3(-0.11, Math.max(0.1, rearKneeDrop), -0.18);

    const lean = 0.08 + p * 0.12;
    shoulderCenter = new THREE.Vector3(
      0,
      hipY + Math.cos(lean) * torsoLen,
      hipZ + Math.sin(lean) * torsoLen
    );
    headPos = new THREE.Vector3(
      0,
      shoulderCenter.y + 0.19,
      shoulderCenter.z + 0.03
    );

    lElbow = new THREE.Vector3(0.24, shoulderCenter.y - 0.25, shoulderCenter.z + 0.02);
    rElbow = new THREE.Vector3(-0.24, shoulderCenter.y - 0.25, shoulderCenter.z + 0.02);
    lHand = new THREE.Vector3(0.26, lElbow.y - 0.23, lElbow.z + 0.04);
    rHand = new THREE.Vector3(-0.26, rElbow.y - 0.23, rElbow.z + 0.04);
  } else if (exerciseKey === 'bicep_curl') {
    // Upright athletic stance, elbows pinned at sides, forearms curl smoothly
    lAnkle = new THREE.Vector3(0.11, ankleY, 0);
    rAnkle = new THREE.Vector3(-0.11, ankleY, 0);
    lKnee = new THREE.Vector3(0.11, ankleY + shinLen, 0.02);
    rKnee = new THREE.Vector3(-0.11, ankleY + shinLen, 0.02);
    hipCenter = new THREE.Vector3(0, ankleY + shinLen + thighLen, -0.01);
    shoulderCenter = new THREE.Vector3(0, hipCenter.y + torsoLen, 0);
    headPos = new THREE.Vector3(0, shoulderCenter.y + 0.19, 0.01);

    const upperSwing = p * 0.09;
    const elbowFlexRad = 0.22 + p * 2.15; // ~167 deg down to ~44 deg
    const lSh = new THREE.Vector3(0.20, shoulderCenter.y, shoulderCenter.z);
    const rSh = new THREE.Vector3(-0.20, shoulderCenter.y, shoulderCenter.z);

    lElbow = new THREE.Vector3(
      lSh.x + 0.02,
      lSh.y - Math.cos(upperSwing) * upperArmLen,
      lSh.z + Math.sin(upperSwing) * upperArmLen
    );
    rElbow = new THREE.Vector3(
      rSh.x - 0.02,
      rSh.y - Math.cos(upperSwing) * upperArmLen,
      rSh.z + Math.sin(upperSwing) * upperArmLen
    );

    const forearmAngleFromDown = upperSwing + elbowFlexRad;
    lHand = new THREE.Vector3(
      lElbow.x,
      lElbow.y - Math.cos(forearmAngleFromDown) * forearmLen,
      lElbow.z + Math.sin(forearmAngleFromDown) * forearmLen
    );
    rHand = new THREE.Vector3(
      rElbow.x,
      rElbow.y - Math.cos(forearmAngleFromDown) * forearmLen,
      rElbow.z + Math.sin(forearmAngleFromDown) * forearmLen
    );
  } else {
    // Squat: feet grounded at y = 0, knees track forward, hips descend back, torso braces forward
    const shinAngle = 0.05 + p * 0.42;
    const thighAngle = 0.05 + p * 1.18;
    const torsoLean = 0.06 + p * 0.54;

    lAnkle = new THREE.Vector3(0.125, ankleY, 0);
    rAnkle = new THREE.Vector3(-0.125, ankleY, 0);

    lKnee = new THREE.Vector3(
      0.145,
      ankleY + Math.cos(shinAngle) * shinLen,
      Math.sin(shinAngle) * shinLen
    );
    rKnee = new THREE.Vector3(
      -0.145,
      ankleY + Math.cos(shinAngle) * shinLen,
      Math.sin(shinAngle) * shinLen
    );

    const hipY = lKnee.y + Math.cos(thighAngle) * thighLen;
    const hipZ = lKnee.z - Math.sin(thighAngle) * thighLen;
    hipCenter = new THREE.Vector3(0, hipY, hipZ);

    shoulderCenter = new THREE.Vector3(
      0,
      hipY + Math.cos(torsoLean) * torsoLen,
      hipZ + Math.sin(torsoLean) * torsoLen
    );
    headPos = new THREE.Vector3(
      0,
      shoulderCenter.y + 0.19,
      shoulderCenter.z + Math.sin(torsoLean * 0.4) * 0.08
    );

    // Arms grip barbell on upper back cleanly without clipping torso/head
    const barPos = new THREE.Vector3(0, shoulderCenter.y + 0.04, shoulderCenter.z - 0.07);
    lHand = new THREE.Vector3(0.36, barPos.y, barPos.z);
    rHand = new THREE.Vector3(-0.36, barPos.y, barPos.z);
    lElbow = new THREE.Vector3(0.30, barPos.y - 0.18, barPos.z - 0.11);
    rElbow = new THREE.Vector3(-0.30, barPos.y - 0.18, barPos.z - 0.11);
  }

  const lHip = new THREE.Vector3(0.105, hipCenter.y, hipCenter.z);
  const rHip = new THREE.Vector3(-0.105, hipCenter.y, hipCenter.z);
  const lShoulder = new THREE.Vector3(0.20, shoulderCenter.y, shoulderCenter.z);
  const rShoulder = new THREE.Vector3(-0.20, shoulderCenter.y, shoulderCenter.z);

  orientLimbBetween(parts.torso, hipCenter, shoulderCenter, 2.0);
  orientLimbBetween(parts.neck, shoulderCenter, headPos, 0.9);
  orientLimbBetween(parts.pelvisBar, lHip, rHip, 1.15);
  orientLimbBetween(parts.shoulderBar, lShoulder, rShoulder, 1.15);
  orientLimbBetween(parts.lUpperArm, lShoulder, lElbow, 0.85);
  orientLimbBetween(parts.lForearm, lElbow, lHand, 0.72);
  orientLimbBetween(parts.rUpperArm, rShoulder, rElbow, 0.85);
  orientLimbBetween(parts.rForearm, rElbow, rHand, 0.72);
  orientLimbBetween(parts.lThigh, lHip, lKnee, 1.32);
  orientLimbBetween(parts.lShin, lKnee, lAnkle, 0.95);
  orientLimbBetween(parts.rThigh, rHip, rKnee, 1.32);
  orientLimbBetween(parts.rShin, rKnee, rAnkle, 0.95);

  parts.head.position.copy(headPos);
  parts.lFoot.position.set(lAnkle.x, footY, lAnkle.z + 0.045);
  parts.rFoot.position.set(rAnkle.x, footY, rAnkle.z + 0.045);

  parts.joints.pelvis.position.copy(hipCenter);
  parts.joints.chest.position.copy(shoulderCenter);
  parts.joints.lShoulder.position.copy(lShoulder);
  parts.joints.rShoulder.position.copy(rShoulder);
  parts.joints.lElbow.position.copy(lElbow);
  parts.joints.rElbow.position.copy(rElbow);
  parts.joints.lHand.position.copy(lHand);
  parts.joints.rHand.position.copy(rHand);
  parts.joints.lHip.position.copy(lHip);
  parts.joints.rHip.position.copy(rHip);
  parts.joints.lKnee.position.copy(lKnee);
  parts.joints.rKnee.position.copy(rKnee);
  parts.joints.lAnkle.position.copy(lAnkle);
  parts.joints.rAnkle.position.copy(rAnkle);

  parts.anchors.backBar.position.set(0, shoulderCenter.y + 0.04, shoulderCenter.z - 0.07);
  parts.anchors.lHand.position.copy(lHand);
  parts.anchors.rHand.position.copy(rHand);
  parts.anchors.lHand.rotation.set(0, Math.PI / 2, 0);
  parts.anchors.rHand.rotation.set(0, Math.PI / 2, 0);
};

const disposeObjectTree = (root) => {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (!m) return;
        materials.add(m);
        ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].forEach((k) => {
          if (m[k]) textures.add(m[k]);
        });
      });
    }
  });

  geometries.forEach((g) => { if (!g.userData?._sharedCacheResource) g.dispose(); });
  textures.forEach((t) => { if (!t.userData?._sharedCacheResource) t.dispose(); });
  materials.forEach((m) => { if (!m.userData?._sharedCacheResource) m.dispose(); });
};

const compute3DJointAngleDeg = (a, b, c) => {
  if (!a || !b || !c) return null;
  const v1 = new THREE.Vector3().subVectors(a, b);
  const v2 = new THREE.Vector3().subVectors(c, b);
  const len1 = v1.length();
  const len2 = v2.length();
  if (len1 < 1e-5 || len2 < 1e-5) return null;
  const cos = Math.min(1, Math.max(-1, v1.dot(v2) / (len1 * len2)));
  return (Math.acos(cos) * 180) / Math.PI;
};

export class Exercise3DEngine {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.config = options.config || null;
    this.ghostMode = Boolean(options.ghostMode);
    this.tempo = options.tempo || this.config?.defaultTempo || [2, 0, 2, 0];
    this.onPhaseChange = options.onPhaseChange || null;
    this.onStatusChange = options.onStatusChange || null;

    this.isPlaying = options.autoPlay !== false;
    this.elapsedSec = 0;
    this.lastTickMs = 0;
    this.rafId = null;
    this.disposed = false;

    this.usingFallback = false;
    this.mixer = null;
    this.action = null;
    this.clipDuration = 2.0;
    this.modelRoot = null;
    this.proceduralParts = null;
    this.lastFrame = {
      phase: 'eccentric',
      phaseProgress: 0,
      repProgress: 0,
      actionTime: 0,
      cycleCount: 0,
      cycleDuration: 4,
    };
    this.lastReportedPhase = null;
    this.lastReportedCycle = -1;

    this.cameraAnim = null;
    this.boneRefs = null;
    this.ghostOrientation = 'front';
    this.ghostCalibration = null;

    this._initScene();
  }

  _initScene() {
    const width = this.canvas.clientWidth || 320;
    const height = this.canvas.clientHeight || 320;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 40);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: this.ghostMode,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    if (this.ghostMode) {
      this.renderer.setClearColor(0x000000, 0);
    } else {
      this.renderer.setClearColor(0x070b14, 1);
    }

    // Lighting
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.15);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(2.5, 4.5, 3.2);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-2.5, 2.2, -2.5);
    this.scene.add(rimLight);

    if (!this.ghostMode) {
      const grid = new THREE.GridHelper(6, 16, 0x1e3a8a, 0x172554);
      grid.position.y = 0;
      this.scene.add(grid);

      const floorDisc = new THREE.Mesh(
        new THREE.CircleGeometry(1.4, 32),
        new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          roughness: 0.85,
          metalness: 0.1,
        })
      );
      floorDisc.rotation.x = -Math.PI / 2;
      floorDisc.position.y = -0.002;
      this.scene.add(floorDisc);

      this.controls = new OrbitControls(this.camera, this.canvas);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.08;
      this.controls.enablePan = false;
      this.controls.minDistance = 1.1;
      this.controls.maxDistance = 5.2;
      this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
      this.controls.addEventListener('start', () => {
        this.cameraAnim = null;
      });
    } else {
      this.camera.position.set(0, 1.0, 2.95);
      this.camera.lookAt(0, 0.9, 0);
    }

    const defaultView = this.config?.recommendedView || 'side';
    if (!this.ghostMode) {
      this.setCameraPreset(defaultView, true);
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.canvas.parentElement || this.canvas);
    }
  }

  handleResize() {
    if (this.disposed || !this.renderer || !this.camera) return;
    const host = this.canvas.parentElement || this.canvas;
    const w = host.clientWidth || 320;
    const h = host.clientHeight || 320;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
  }

  async load(config) {
    const myLoadSeq = (this._loadSeq = (this._loadSeq || 0) + 1);
    this.config = config || this.config;
    if (this.config?.defaultTempo && !this._customTempoSet) {
      this.tempo = this.config.defaultTempo;
    }
    this._emitStatus({ loading: true, usingFallback: false, error: null });

    if (this.modelRoot) {
      this.scene.remove(this.modelRoot);
      disposeObjectTree(this.modelRoot);
      this.modelRoot = null;
      this.mixer = null;
      this.action = null;
      this.proceduralParts = null;
      this.boneRefs = null;
    }

    try {
      const baseUrl = this.config?.baseModelUrl || '/assets/models/coach_base.glb';
      const animUrl = this.config?.animationUrl;
      const [baseGltf, animGltf] = await Promise.all([
        loadBaseGltfOnce(baseUrl),
        loadAnimGltfOnce(animUrl),
      ]);

      if (this.disposed || this._loadSeq !== myLoadSeq) return;

      const cloned = cloneSkinnedScene(baseGltf.scene);
      const rootGroup = new THREE.Group();
      rootGroup.add(cloned);

      const box = new THREE.Box3().setFromObject(cloned);
      if (!box.isEmpty()) {
        cloned.position.y -= box.min.y;
      }

      const rawClip = animGltf.animations?.[0];
      if (!rawClip) throw new AssetUnavailableError('No animation clip in GLB');

      let targetClip = rawClip;
      if (animGltf.scene) {
        try {
          targetClip = retargetClip(cloned, animGltf.scene, rawClip);
        } catch (err) {
          targetClip = rawClip;
        }
      }

      this.mixer = new THREE.AnimationMixer(cloned);
      this.action = this.mixer.clipAction(targetClip);
      this.action.play();
      this.action.paused = true;
      this.clipDuration = Math.max(0.1, targetClip.duration || 2.0);
      this.usingFallback = false;

      if (this.config?.prop) {
        const propMesh = createGymProp(this.config.prop, this.ghostMode);
        if (this.config.prop === 'barbell' && this.config.propAttach === 'shoulders') {
          const spine = findBone(cloned, ['Spine2', 'UpperBack', 'Chest', 'Neck']);
          if (spine) {
            propMesh.position.set(0, 0.08, -0.1);
            spine.add(propMesh);
          }
        } else {
          const rightHand = findBone(cloned, ['RightHand', 'Hand_R', 'mixamorigRightHand']);
          const leftHand = findBone(cloned, ['LeftHand', 'Hand_L', 'mixamorigLeftHand']);
          if (rightHand) {
            rightHand.add(propMesh);
          }
          if (leftHand && this.config.prop === 'dumbbell') {
            leftHand.add(createGymProp('dumbbell', this.ghostMode));
          }
        }
      }

      if (this.ghostMode) {
        applyGhostMaterial(rootGroup);
      }

      this.boneRefs = {
        shoulder: findBone(cloned, ['LeftArm', 'LeftShoulder', 'mixamorigLeftArm']),
        elbow: findBone(cloned, ['LeftForeArm', 'LeftElbow', 'mixamorigLeftForeArm']),
        hand: findBone(cloned, ['LeftHand', 'mixamorigLeftHand']),
        hip: findBone(cloned, ['LeftUpLeg', 'LeftHip', 'mixamorigLeftUpLeg']),
        knee: findBone(cloned, ['LeftLeg', 'LeftKnee', 'mixamorigLeftLeg']),
        ankle: findBone(cloned, ['LeftFoot', 'LeftAnkle', 'mixamorigLeftFoot']),
      };

      this.modelRoot = rootGroup;
      this.scene.add(this.modelRoot);
      this._applyGhostTransform();
      this._emitStatus({ loading: false, usingFallback: false, error: null });
    } catch (err) {
      if (this.disposed || this._loadSeq !== myLoadSeq) return;
      this._mountProceduralFallback();
    }

    this._applyCurrentFrame(0);
    this._startLoop();
  }

  _mountProceduralFallback() {
    this.usingFallback = true;
    const { root, parts } = buildProceduralRig(this.config?.prop || null, this.ghostMode);
    this.modelRoot = root;
    this.proceduralParts = parts;
    this.clipDuration = 2.0;
    this.scene.add(this.modelRoot);
    this._applyGhostTransform();
    this._emitStatus({ loading: false, usingFallback: true, error: null });
  }

  _applyGhostTransform() {
    if (!this.modelRoot || !this.ghostMode) return;
    const rotMap = {
      front: 0,
      left: Math.PI / 2,
      right: -Math.PI / 2,
    };
    this.modelRoot.rotation.y = rotMap[this.ghostOrientation] || 0;

    if (this.ghostCalibration) {
      const { scale = 1, floorY = 0.85, offsetX = 0 } = this.ghostCalibration;
      const dist = this.camera.position.z;
      const vFovRad = (this.camera.fov * Math.PI) / 180;
      const viewHeightAtOrigin = 2 * Math.tan(vFovRad / 2) * dist;
      const viewWidthAtOrigin = viewHeightAtOrigin * this.camera.aspect;

      const worldY = (0.5 - floorY) * viewHeightAtOrigin + 0.9;
      const worldX = offsetX * viewWidthAtOrigin;
      this.modelRoot.scale.setScalar(scale);
      this.modelRoot.position.set(worldX, worldY, 0);
    } else {
      this.modelRoot.scale.setScalar(1);
      this.modelRoot.position.set(0, 0, 0);
    }
  }

  setGhostOrientation(orientation) {
    this.ghostOrientation = orientation || 'front';
    this._applyGhostTransform();
  }

  setGhostCalibration(calibration) {
    this.ghostCalibration = calibration || null;
    this._applyGhostTransform();
  }

  setTempo(tempo) {
    this._customTempoSet = true;
    this.tempo = tempo;
  }

  setPlaying(playing) {
    this.isPlaying = Boolean(playing);
    this.lastTickMs = performance.now();
  }

  resetTimeline() {
    this.elapsedSec = 0;
    this.lastReportedPhase = null;
    this.lastReportedCycle = -1;
    this._applyCurrentFrame(0);
  }

  setCameraPreset(presetKey, immediate = false) {
    if (this.ghostMode || !this.controls) return;
    const presets = this.config?.cameraPresets || {};
    const fallbackPreset = { position: [2.6, 1.2, 0.4], target: [0, 0.9, 0] };
    const preset = presets[presetKey] || Object.values(presets)[0] || fallbackPreset;
    const nextPos = new THREE.Vector3(...(preset.position || fallbackPreset.position));
    const nextTarget = new THREE.Vector3(...(preset.target || fallbackPreset.target));

    if (immediate) {
      this.camera.position.copy(nextPos);
      this.controls.target.copy(nextTarget);
      this.controls.update();
      this.cameraAnim = null;
      return;
    }

    this.cameraAnim = {
      startPos: this.camera.position.clone(),
      endPos: nextPos,
      startTarget: this.controls.target.clone(),
      endTarget: nextTarget,
      startMs: performance.now(),
      durationMs: 450,
    };
  }

  _applyCurrentFrame(elapsedSec) {
    const frame = computeTempoFrame({
      elapsedSec,
      tempo: this.tempo,
      peakRatio: this.config?.peakRatio ?? 0.5,
      clipDuration: this.clipDuration,
    });
    this.lastFrame = frame;

    if (!this.usingFallback && this.mixer && this.action) {
      this.action.time = frame.actionTime;
      this.mixer.update(0);
    } else if (this.proceduralParts) {
      updateProceduralPose(this.proceduralParts, this.config?.key || 'squat', frame.repProgress);
    }

    if (
      this.onPhaseChange &&
      (frame.phase !== this.lastReportedPhase || frame.cycleCount !== this.lastReportedCycle)
    ) {
      this.lastReportedPhase = frame.phase;
      this.lastReportedCycle = frame.cycleCount;
      this.onPhaseChange(frame.phase, frame.cycleCount, frame);
    }
  }

  getCurrentFrame() {
    return this.lastFrame;
  }

  getCurrentGhostJointAngles() {
    if (!this.usingFallback && this.boneRefs && this.boneRefs.hip && this.boneRefs.knee && this.boneRefs.ankle) {
      const pSh = new THREE.Vector3();
      const pEl = new THREE.Vector3();
      const pHa = new THREE.Vector3();
      const pHi = new THREE.Vector3();
      const pKn = new THREE.Vector3();
      const pAn = new THREE.Vector3();
      this.boneRefs.shoulder?.getWorldPosition(pSh);
      this.boneRefs.elbow?.getWorldPosition(pEl);
      this.boneRefs.hand?.getWorldPosition(pHa);
      this.boneRefs.hip.getWorldPosition(pHi);
      this.boneRefs.knee.getWorldPosition(pKn);
      this.boneRefs.ankle.getWorldPosition(pAn);

      const knee = compute3DJointAngleDeg(pHi, pKn, pAn);
      const hip = this.boneRefs.shoulder ? compute3DJointAngleDeg(pSh, pHi, pKn) : null;
      const elbow =
        this.boneRefs.shoulder && this.boneRefs.elbow && this.boneRefs.hand
          ? compute3DJointAngleDeg(pSh, pEl, pHa)
          : null;
      const shoulder =
        this.boneRefs.shoulder && this.boneRefs.elbow
          ? compute3DJointAngleDeg(pHi, pSh, pEl)
          : null;

      if (knee !== null && hip !== null) {
        return {
          knee: Math.round(knee),
          hip: Math.round(hip),
          elbow: elbow !== null ? Math.round(elbow) : 160,
          shoulder: shoulder !== null ? Math.round(shoulder) : 25,
        };
      }
    }

    const ranges = this.config?.jointAngleRanges || {
      knee: [172, 85],
      hip: [174, 82],
      shoulder: [25, 32],
      elbow: [165, 45],
    };
    const p = this.lastFrame?.repProgress ?? 0;
    const out = {};
    for (const [joint, [startDeg, peakDeg]] of Object.entries(ranges)) {
      out[joint] = Math.round(startDeg + (peakDeg - startDeg) * p);
    }
    return out;
  }

  _startLoop() {
    if (this.rafId !== null) return;
    this.lastTickMs = performance.now();

    const tick = (now) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);

      const dtSec = Math.min(0.1, Math.max(0, (now - this.lastTickMs) / 1000));
      this.lastTickMs = now;

      if (this.isPlaying) {
        this.elapsedSec += dtSec;
        this._applyCurrentFrame(this.elapsedSec);
      }

      if (this.cameraAnim && this.controls) {
        const rawT = (now - this.cameraAnim.startMs) / this.cameraAnim.durationMs;
        const eased = easeOutCubic(rawT);
        this.camera.position.lerpVectors(this.cameraAnim.startPos, this.cameraAnim.endPos, eased);
        this.controls.target.lerpVectors(this.cameraAnim.startTarget, this.cameraAnim.endTarget, eased);
        if (rawT >= 1) this.cameraAnim = null;
      }

      if (this.controls) this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  _emitStatus(status) {
    if (this.onStatusChange) {
      this.onStatusChange(status);
    }
  }

  dispose() {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.controls) {
      this.controls.dispose();
      this.controls = null;
    }
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    if (this.scene) {
      disposeObjectTree(this.scene);
      this.scene.clear();
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}
