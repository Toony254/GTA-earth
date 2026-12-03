import * as THREE from 'three/webgpu';
import {
  ANKLE, ARM_X, ELBOW, HIP, Joint, KNEE, LEG_X, NECK, SHOULDER, SPINE, WRIST,
  humanGeometry, outfitVariant, type HumanRole,
} from './HumanGeometry';

export type { HumanRole } from './HumanGeometry';
export type HumanGesture = 'wave' | 'point' | 'punch';

export interface HumanModel {
  readonly root: THREE.Group;
  update(dt: number, speed: number, distance: number, gesture?: HumanGesture): void;
  dispose(): void;
}

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.87 });
const bounds = new THREE.Sphere(new THREE.Vector3(0, 0.94, 0), 1.19);
const TAU = Math.PI * 2;
const THIGH_LENGTH = HIP - KNEE;
const SHIN_LENGTH = KNEE - ANKLE;
const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

function hashSeed(seed: number): number {
  let hash = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 16), 0xc2b2ae35);
  return (hash ^ (hash >>> 13)) >>> 0;
}

function footTravel(cycle: number, stance: number): number {
  if (cycle < stance) return 1 - 2 * cycle / stance;
  return -Math.cos(Math.PI * (cycle - stance) / (1 - stance));
}

/** Build an independently animated actor with shared meshes and material. +Z forward, Y=0 at the soles. */
export function createHumanModel(seed: number, role: HumanRole): HumanModel {
  const root = new THREE.Group();
  const player = role === 'player';
  const variant = outfitVariant(role, seed);
  const shape = hashSeed(seed);
  const upright = (shape & 255) / 255;
  const build = ((shape >>> 8) & 255) / 255;
  let near = player;
  const mesh = new THREE.SkinnedMesh(humanGeometry(role, variant, near), material);
  mesh.boundingSphere = bounds;
  mesh.castShadow = player;
  mesh.receiveShadow = true;
  root.add(mesh);

  const bones: THREE.Bone[] = [];
  function bone(index: Joint, name: string, parent: THREE.Object3D, x: number, y: number): THREE.Bone {
    const joint = new THREE.Bone();
    joint.name = name;
    joint.position.set(x, y, 0);
    parent.add(joint);
    bones[index] = joint;
    return joint;
  }

  const hips = bone(Joint.Hips, 'hips', mesh, 0, HIP);
  const spine = bone(Joint.Spine, 'spine', hips, 0, SPINE - HIP);
  const head = bone(Joint.Head, 'head', spine, 0, NECK - SPINE);
  const leftArm = bone(Joint.LeftShoulder, 'left shoulder', spine, -ARM_X, SHOULDER - SPINE);
  const leftElbow = bone(Joint.LeftElbow, 'left elbow', leftArm, 0, ELBOW - SHOULDER);
  const leftWrist = bone(Joint.LeftWrist, 'left wrist', leftElbow, 0, WRIST - ELBOW);
  const rightArm = bone(Joint.RightShoulder, 'right shoulder', spine, ARM_X, SHOULDER - SPINE);
  const rightElbow = bone(Joint.RightElbow, 'right elbow', rightArm, 0, ELBOW - SHOULDER);
  const rightWrist = bone(Joint.RightWrist, 'right wrist', rightElbow, 0, WRIST - ELBOW);
  const leftLeg = bone(Joint.LeftHip, 'left hip', hips, -LEG_X, 0);
  const leftKnee = bone(Joint.LeftKnee, 'left knee', leftLeg, 0, KNEE - HIP);
  const leftAnkle = bone(Joint.LeftAnkle, 'left ankle', leftKnee, 0, ANKLE - KNEE);
  const rightLeg = bone(Joint.RightHip, 'right hip', hips, LEG_X, 0);
  const rightKnee = bone(Joint.RightKnee, 'right knee', rightLeg, 0, KNEE - HIP);
  const rightAnkle = bone(Joint.RightAnkle, 'right ankle', rightKnee, 0, ANKLE - KNEE);
  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton);

  if (!player) root.scale.set(lerp(0.88, 1.14, build), lerp(0.91, 1.07, upright), lerp(0.90, 1.13, build));
  let cycle = ((shape >>> 16) & 255) / 256;
  let clock = cycle * 10;
  let gaitSpeed = 0;
  let lastGesture: HumanGesture | undefined;
  let activeGesture: HumanGesture | undefined;
  let gestureTime = 0;

  function poseLeg(
    phase: number, z: number, stance: number, move: number, run: number,
    upper: THREE.Bone, lower: THREE.Bone, foot: THREE.Bone,
  ): void {
    const air = clamp((phase - stance) / (1 - stance), 0, 1);
    const lift = Math.sin(air * Math.PI);
    const vertical = hips.position.y - ANKLE - lift * move * lerp(0.115, 0.25, run);
    const length = Math.min(Math.hypot(vertical, z), THIGH_LENGTH + SHIN_LENGTH);
    const flex = Math.acos(clamp(
      (length * length - THIGH_LENGTH * THIGH_LENGTH - SHIN_LENGTH * SHIN_LENGTH) / (2 * THIGH_LENGTH * SHIN_LENGTH),
      -1, 1,
    ));
    // The two-link solve keeps the stance sole at ground height through the stride.
    const pitch = Math.atan2(-z, vertical) - Math.atan2(SHIN_LENGTH * Math.sin(flex), THIGH_LENGTH + SHIN_LENGTH * Math.cos(flex));
    upper.rotation.x = pitch;
    lower.rotation.x = flex;
    foot.rotation.x = move * lift * (0.21 - 0.52 * air) - pitch - flex;
  }

  function update(dt: number, speed: number, distance: number, gesture?: HumanGesture): void {
    // Hysteresis avoids detail and shadow flicker at the distance cutoffs.
    const wantNear = player || distance < (near ? 35 : 30);
    if (wantNear !== near) {
      near = wantNear;
      mesh.geometry = humanGeometry(role, variant, near);
    }
    mesh.castShadow = player || (near && distance < (mesh.castShadow ? 24 : 21));

    dt = clamp(dt, 0, 0.10);
    gaitSpeed = damp(gaitSpeed, Math.max(speed, 0), 10, dt);
    const move = smoothstep(gaitSpeed, 0.04, 1.65);
    const run = player ? smoothstep(gaitSpeed, 3.5, 7.2) : smoothstep(gaitSpeed, 2.8, 6.4);
    const cadence = lerp(1.2, 2.65, run);
    clock += dt;
    cycle = (cycle + dt * move * cadence) % 1;
    const phase = cycle * TAU;
    const swing = Math.sin(phase);
    const sway = Math.cos(phase);
    const breath = Math.sin(clock * 2.0);
    const stance = lerp(0.62, 0.47, run);
    const stride = Math.min((THIGH_LENGTH + SHIN_LENGTH) * 0.78, gaitSpeed * stance / (2 * cadence));
    const otherCycle = (cycle + 0.5) % 1;
    const leftZ = footTravel(cycle, stance) * stride;
    const rightZ = footTravel(otherCycle, stance) * stride;
    const reach = Math.max(Math.abs(leftZ), Math.abs(rightZ));
    hips.position.y = ANKLE + Math.sqrt((THIGH_LENGTH + SHIN_LENGTH) ** 2 - reach ** 2)
      - move * (0.009 + 0.013 * Math.sin(phase) ** 2);
    poseLeg(cycle, leftZ, stance, move, run, leftLeg, leftKnee, leftAnkle);
    poseLeg(otherCycle, rightZ, stance, move, run, rightLeg, rightKnee, rightAnkle);

    spine.rotation.set(0.006 * breath + move * lerp(0.02, 0.22, run), 0.09 * move * sway, 0.035 * move * swing + (1 - move) * 0.014 * breath);
    head.rotation.set(-spine.rotation.x * 0.45 + (1 - move) * 0.035 * Math.sin(clock * 0.9), -spine.rotation.y * 0.52 + (1 - move) * 0.09 * Math.sin(clock * 0.67), -spine.rotation.z * 0.65);
    leftArm.rotation.set(-0.04 + leftZ * lerp(1.08, 1.85, run), 0, -0.11 - 0.06 * run);
    rightArm.rotation.set(-0.04 + rightZ * lerp(1.08, 1.85, run), 0, 0.11 + 0.06 * run);
    leftElbow.rotation.set(-0.11 - move * lerp(0.13, 0.83, run), 0, 0);
    rightElbow.rotation.copy(leftElbow.rotation);
    leftWrist.rotation.set(0.08 * move * sway, -0.13, 0);
    rightWrist.rotation.set(-0.08 * move * sway, 0.13, 0);

    if (gesture !== undefined && gesture !== lastGesture) {
      activeGesture = gesture;
      gestureTime = 0;
    }
    lastGesture = gesture;
    if (activeGesture) {
      gestureTime += dt;
      const wave = activeGesture === 'wave';
      const punch = activeGesture === 'punch';
      const duration = punch ? 0.31 : wave ? 1.4 : 1.25;
      const weight = smoothstep(gestureTime, 0, punch ? 0.07 : 0.22) * (1 - smoothstep(gestureTime, duration - (punch ? 0.15 : 0.3), duration)) * (1 - 0.65 * run);
      rightArm.rotation.x = lerp(rightArm.rotation.x, wave ? -0.44 : -1.47, weight);
      rightArm.rotation.z = lerp(rightArm.rotation.z, wave ? 0.91 : 0.11, weight);
      rightElbow.rotation.x = lerp(rightElbow.rotation.x, wave ? -0.29 : -0.14, weight);
      rightElbow.rotation.z = (wave ? 1.23 + 0.13 * Math.sin(gestureTime * 15) : 0) * weight;
      rightWrist.rotation.z = (wave ? 0.31 * Math.sin(gestureTime * 19) : -0.10) * weight;
      spine.rotation.y += 0.17 * weight;
      head.rotation.y += 0.15 * weight;
      if (gestureTime >= duration) activeGesture = undefined;
    }
  }

  update(0, 0, Infinity);
  return { root, update, dispose: () => { root.removeFromParent(); skeleton.dispose(); } };
}
