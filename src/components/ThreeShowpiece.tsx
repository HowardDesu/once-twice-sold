import React, { useEffect, useRef } from 'react';
import {
  AmbientLight,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  PointLight,
  Scene,
  TorusGeometry,
  Vector2,
  WebGLRenderer,
} from 'three';
import type { ThreeShowpieceSlotId } from '../shared/heroAnimations';

export interface ThreeShowpieceProps {
  slotId: ThreeShowpieceSlotId;
  width?: number;
  height?: number;
  accentColor?: string;
  loop?: boolean;
  onError?: () => void;
  className?: string;
}

interface SceneController {
  update: (elapsed: number, loop: boolean) => void;
}

interface SparkParticle {
  mesh: Mesh;
  material: MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinY: number;
  baseScale: number;
  delay: number;
}

interface OrbitStar {
  mesh: Mesh;
  radius: number;
  baseY: number;
  speed: number;
  phase: number;
  twinkleSpeed: number;
  baseScale: number;
}

interface CoinParticle {
  group: Group;
  delay: number;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  initRotZ: number;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - (1 - c) ** 3;
}

function easeInCubic(t: number): number {
  const c = clamp01(t);
  return c ** 3;
}

function easeOutBack(t: number, overshoot = 1.70158): number {
  const c = clamp01(t);
  const p = c - 1;
  return 1 + (overshoot + 1) * p ** 3 + overshoot * p ** 2;
}

function parseSafeColor(input: string | undefined, fallbackHex: number): Color {
  if (input && typeof input === 'string') {
    try {
      return new Color(input);
    } catch {
      // Fall back to curated gallery gold.
    }
  }
  return new Color(fallbackHex);
}

function disposeSceneResources(scene: Scene): void {
  const geometries = new Set<{ dispose: () => void }>();
  const materials = new Set<{ dispose: () => void }>();

  scene.traverse((obj) => {
    if (obj instanceof Mesh) {
      if (obj.geometry && typeof obj.geometry.dispose === 'function') {
        geometries.add(obj.geometry);
      }
      if (Array.isArray(obj.material)) {
        for (const mat of obj.material) {
          if (mat && typeof mat.dispose === 'function') {
            materials.add(mat);
          }
        }
      } else if (obj.material && typeof obj.material.dispose === 'function') {
        materials.add(obj.material);
      }
    }
  });

  for (const geometry of geometries) {
    geometry.dispose();
  }
  for (const material of materials) {
    material.dispose();
  }
}

function buildGavelSlamScene(
  scene: Scene,
  camera: PerspectiveCamera,
  accent: Color
): SceneController {
  camera.position.set(0.45, 2.15, 6.45);
  camera.lookAt(-0.1, 0.28, 0);

  const ambient = new AmbientLight(0xfff5e4, 0.72);
  scene.add(ambient);

  const keyLight = new DirectionalLight(0xfff0d4, 2.25);
  keyLight.position.set(3.4, 5.5, 4.2);
  scene.add(keyLight);

  const rimLight = new DirectionalLight(0xcbe0ff, 0.95);
  rimLight.position.set(-4.0, 2.8, -3.5);
  scene.add(rimLight);

  const impactLight = new PointLight(accent, 0, 10);
  impactLight.position.set(-0.55, 0.15, 1.35);
  scene.add(impactLight);

  const root = new Group();
  root.rotation.y = 0.22;
  scene.add(root);

  // Materials
  const mahoganyMat = new MeshStandardMaterial({
    color: 0x3b1d12,
    roughness: 0.42,
    metalness: 0.08,
  });
  const blockTopMat = new MeshStandardMaterial({
    color: 0x562918,
    roughness: 0.34,
    metalness: 0.1,
  });
  const walnutMat = new MeshStandardMaterial({
    color: 0x7c4324,
    roughness: 0.36,
    metalness: 0.06,
  });
  const handleMat = new MeshStandardMaterial({
    color: 0x92512b,
    roughness: 0.38,
    metalness: 0.06,
  });
  const brassMat = new MeshStandardMaterial({
    color: 0xeac258,
    roughness: 0.2,
    metalness: 0.86,
  });

  // Sounding block
  const blockGroup = new Group();
  blockGroup.position.set(-0.55, -0.78, 0);
  root.add(blockGroup);

  const blockBase = new Mesh(new CylinderGeometry(0.95, 1.07, 0.34, 36), mahoganyMat);
  blockGroup.add(blockBase);

  const blockStep = new Mesh(new CylinderGeometry(0.79, 0.92, 0.14, 36), blockTopMat);
  blockStep.position.y = 0.22;
  blockGroup.add(blockStep);

  const blockInlay = new Mesh(new TorusGeometry(0.84, 0.024, 12, 48), brassMat);
  blockInlay.rotation.x = Math.PI / 2;
  blockInlay.position.y = 0.16;
  blockGroup.add(blockInlay);

  // Gavel pivot group (right-hand handle pivot; negative Z rotation lifts head UP)
  const gavelPivot = new Group();
  gavelPivot.position.set(1.48, -0.01, 0);
  root.add(gavelPivot);

  const headGroup = new Group();
  headGroup.position.set(-2.03, 0, 0);
  gavelPivot.add(headGroup);

  const headBarrel = new Mesh(new CylinderGeometry(0.28, 0.28, 0.86, 32), walnutMat);
  headGroup.add(headBarrel);

  const topCap = new Mesh(new CylinderGeometry(0.325, 0.28, 0.08, 32), blockTopMat);
  topCap.position.y = 0.44;
  headGroup.add(topCap);

  const bottomCap = new Mesh(new CylinderGeometry(0.28, 0.325, 0.08, 32), blockTopMat);
  bottomCap.position.y = -0.44;
  headGroup.add(bottomCap);

  const topBevelRing = new Mesh(new TorusGeometry(0.312, 0.024, 12, 36), brassMat);
  topBevelRing.rotation.x = Math.PI / 2;
  topBevelRing.position.y = 0.41;
  headGroup.add(topBevelRing);

  const bottomBevelRing = new Mesh(new TorusGeometry(0.312, 0.024, 12, 36), brassMat);
  bottomBevelRing.rotation.x = Math.PI / 2;
  bottomBevelRing.position.y = -0.41;
  headGroup.add(bottomBevelRing);

  const upperCollar = new Mesh(new CylinderGeometry(0.298, 0.298, 0.082, 32), brassMat);
  upperCollar.position.y = 0.23;
  headGroup.add(upperCollar);

  const lowerCollar = new Mesh(new CylinderGeometry(0.298, 0.298, 0.082, 32), brassMat);
  lowerCollar.position.y = -0.23;
  headGroup.add(lowerCollar);

  // Turned handle extending from pivot to head
  const handleShaft = new Mesh(new CylinderGeometry(0.084, 0.068, 1.92, 24), handleMat);
  handleShaft.rotation.z = Math.PI / 2;
  handleShaft.position.set(-0.96, 0, 0);
  gavelPivot.add(handleShaft);

  const headFerrule = new Mesh(new CylinderGeometry(0.112, 0.092, 0.14, 24), brassMat);
  headFerrule.rotation.z = Math.PI / 2;
  headFerrule.position.set(-1.73, 0, 0);
  gavelPivot.add(headFerrule);

  const gripRingGeo = new TorusGeometry(0.08, 0.015, 10, 24);
  for (const xPos of [-0.14, -0.34, -0.54]) {
    const ring = new Mesh(gripRingGeo, brassMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(xPos, 0, 0);
    gavelPivot.add(ring);
  }

  const endFinial = new Mesh(new CylinderGeometry(0.064, 0.098, 0.12, 24), brassMat);
  endFinial.rotation.z = Math.PI / 2;
  endFinial.position.set(0.04, 0, 0);
  gavelPivot.add(endFinial);

  // Shockwave rings
  const shockMatOuter = new MeshBasicMaterial({
    color: 0xfad261,
    transparent: true,
    opacity: 0,
  });
  const shockOuter = new Mesh(new TorusGeometry(0.46, 0.044, 14, 52), shockMatOuter);
  shockOuter.rotation.x = Math.PI / 2;
  shockOuter.position.set(-0.55, -0.47, 0);
  root.add(shockOuter);

  const shockMatInner = new MeshBasicMaterial({
    color: accent.clone(),
    transparent: true,
    opacity: 0,
  });
  const shockInner = new Mesh(new TorusGeometry(0.36, 0.03, 12, 48), shockMatInner);
  shockInner.rotation.x = Math.PI / 2;
  shockInner.position.set(-0.55, -0.455, 0);
  root.add(shockInner);

  // 14 glowing 3D octahedron sparks
  const sparkGeo = new OctahedronGeometry(0.082, 0);
  const goldSparkColor = new Color(0xffe07d);
  const accentSparkColor = accent.clone().lerp(new Color(0xffffff), 0.25);
  const sparks: SparkParticle[] = [];

  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2 + (i % 2 === 0 ? 0.12 : -0.1);
    const speed = 1.9 + (i % 3) * 0.62;
    const mat = new MeshBasicMaterial({
      color: i % 3 === 0 ? accentSparkColor : goldSparkColor,
      transparent: true,
      opacity: 0,
    });
    const mesh = new Mesh(sparkGeo, mat);
    mesh.position.set(-0.55, -0.45, 0);
    mesh.visible = false;
    root.add(mesh);

    sparks.push({
      mesh,
      material: mat,
      vx: Math.cos(angle) * speed,
      vy: 2.35 + ((i * 7) % 5) * 0.42,
      vz: Math.sin(angle) * speed * 0.72,
      spinX: 5.5 + (i % 4) * 1.6,
      spinY: 4.2 + (i % 3) * 2.1,
      baseScale: 0.75 + (i % 3) * 0.26,
      delay: (i % 4) * 0.014,
    });
  }

  const DURATION = 1.35;
  const IMPACT_TIME = 0.29;

  return {
    update(elapsed: number, loop: boolean): void {
      const t = loop ? elapsed % DURATION : Math.min(elapsed, DURATION);

      // Gavel swing angle (negative = raised up, 0 = flush on block)
      let angle = 0;
      if (t < 0.18) {
        const p = easeOutCubic(t / 0.18);
        angle = -0.34 + (-0.74) * p; // lifts to -1.08 rad
      } else if (t < IMPACT_TIME) {
        const p = easeInCubic((t - 0.18) / (IMPACT_TIME - 0.18));
        angle = -1.08 + 1.11 * p; // slams down to +0.03 rad
      } else if (t < 0.36) {
        const p = easeOutCubic((t - IMPACT_TIME) / 0.07);
        angle = 0.03 - 0.17 * p; // brief rebound to -0.14
      } else if (t < 0.45) {
        const p = easeOutCubic((t - 0.36) / 0.09);
        angle = -0.14 + 0.14 * p; // settles cleanly on block
      } else if (loop && t > 1.06) {
        const p = easeOutCubic((t - 1.06) / (DURATION - 1.06));
        angle = -0.34 * p; // smooth loop lift back to anticipation
      }
      gavelPivot.rotation.z = angle;

      // Subtle camera-facing presentation drift
      root.rotation.y = 0.22 + Math.sin(t * Math.PI * 2 / DURATION) * 0.04;

      // Sounding block impact recoil
      const sinceImpact = t - IMPACT_TIME;
      if (sinceImpact >= 0 && sinceImpact < 0.34) {
        const decay = 1 - sinceImpact / 0.34;
        const squash = Math.sin((sinceImpact / 0.34) * Math.PI * 2.2) * decay * 0.11;
        blockGroup.scale.set(1 + squash * 0.65, 1 - squash, 1 + squash * 0.65);
        blockGroup.position.y = -0.78 - Math.max(0, squash) * 0.18;
      } else {
        blockGroup.scale.set(1, 1, 1);
        blockGroup.position.y = -0.78;
      }

      // Impact point light flash
      if (sinceImpact >= 0 && sinceImpact < 0.45) {
        impactLight.intensity = 4.2 * (1 - sinceImpact / 0.45) ** 2;
      } else {
        impactLight.intensity = 0;
      }

      // Shockwave rings
      if (sinceImpact >= 0 && sinceImpact < 0.68) {
        const p = easeOutCubic(sinceImpact / 0.68);
        shockOuter.visible = true;
        shockOuter.scale.setScalar(0.65 + p * 2.75);
        shockMatOuter.opacity = (1 - p) * 0.92;
      } else {
        shockOuter.visible = false;
        shockMatOuter.opacity = 0;
      }

      const innerTime = sinceImpact - 0.06;
      if (innerTime >= 0 && innerTime < 0.58) {
        const p = easeOutCubic(innerTime / 0.58);
        shockInner.visible = true;
        shockInner.scale.setScalar(0.55 + p * 2.25);
        shockMatInner.opacity = (1 - p) * 0.85;
      } else {
        shockInner.visible = false;
        shockMatInner.opacity = 0;
      }

      // Sparks exploding outward with gravity
      for (const spark of sparks) {
        const st = sinceImpact - spark.delay;
        if (st >= 0 && st < 0.72) {
          const p = st / 0.72;
          spark.mesh.visible = true;
          spark.mesh.position.set(
            -0.55 + spark.vx * st,
            -0.44 + spark.vy * st - 4.15 * st * st,
            spark.vz * st
          );
          spark.mesh.rotation.set(spark.spinX * st, spark.spinY * st, spark.spinX * 0.5 * st);
          const scale = spark.baseScale * (p < 0.18 ? p / 0.18 : 1 - (p - 0.18) / 0.82);
          spark.mesh.scale.setScalar(Math.max(0.01, scale));
          spark.material.opacity = (1 - p * p) * 0.95;
        } else {
          spark.mesh.visible = false;
          spark.material.opacity = 0;
        }
      }
    },
  };
}

function buildWinnerTrophyScene(
  scene: Scene,
  camera: PerspectiveCamera,
  accent: Color
): SceneController {
  camera.position.set(0, 1.35, 5.6);
  camera.lookAt(0, 0.2, 0);

  scene.add(new AmbientLight(0xfff5e0, 0.72));

  const keyLight = new DirectionalLight(0xfff1d6, 2.35);
  keyLight.position.set(3.2, 5.2, 4.4);
  scene.add(keyLight);

  const rimLight = new DirectionalLight(0xc2dcff, 1.1);
  rimLight.position.set(-3.6, 3.0, -3.5);
  scene.add(rimLight);

  const warmFill = new PointLight(0xf5b942, 1.7, 10);
  warmFill.position.set(0, -0.65, 2.2);
  scene.add(warmFill);

  const accentLight = new PointLight(accent, 1.35, 10);
  accentLight.position.set(0, 1.75, -1.8);
  scene.add(accentLight);

  const root = new Group();
  scene.add(root);

  const trophyGroup = new Group();
  root.add(trophyGroup);

  const goldMat = new MeshStandardMaterial({
    color: 0xf4c44e,
    metalness: 0.82,
    roughness: 0.22,
  });
  const brightGoldMat = new MeshStandardMaterial({
    color: 0xffdf7e,
    metalness: 0.88,
    roughness: 0.16,
  });
  const ebonyMat = new MeshStandardMaterial({
    color: 0x1e1817,
    metalness: 0.12,
    roughness: 0.36,
  });

  // Tiered dark-ebony pedestal base
  const lowerPlinth = new Mesh(new BoxGeometry(1.36, 0.24, 1.36), ebonyMat);
  lowerPlinth.position.y = -1.06;
  trophyGroup.add(lowerPlinth);

  const plinthTrim = new Mesh(new BoxGeometry(1.4, 0.042, 1.4), brightGoldMat);
  plinthTrim.position.y = -0.96;
  trophyGroup.add(plinthTrim);

  const frontPlaque = new Mesh(new BoxGeometry(0.62, 0.12, 0.04), brightGoldMat);
  frontPlaque.position.set(0, -1.07, 0.69);
  trophyGroup.add(frontPlaque);

  const upperPlinth = new Mesh(new CylinderGeometry(0.56, 0.68, 0.18, 36), ebonyMat);
  upperPlinth.position.y = -0.85;
  trophyGroup.add(upperPlinth);

  // Lathe-turned gleaming gold gallery chalice (with hollow rolled rim)
  const chaliceProfile: Vector2[] = [
    new Vector2(0.0, 0.0),
    new Vector2(0.47, 0.0),
    new Vector2(0.48, 0.07),
    new Vector2(0.36, 0.14),
    new Vector2(0.18, 0.26),
    new Vector2(0.12, 0.44),
    new Vector2(0.22, 0.56), // sculptural knop
    new Vector2(0.11, 0.68),
    new Vector2(0.14, 0.78),
    new Vector2(0.35, 0.92),
    new Vector2(0.54, 1.24),
    new Vector2(0.6, 1.56),
    new Vector2(0.64, 1.66), // rolled outer lip
    new Vector2(0.58, 1.7),
    new Vector2(0.52, 1.64), // inner rim
    new Vector2(0.46, 1.28),
    new Vector2(0.28, 0.98),
    new Vector2(0.0, 0.92),
  ];
  const chaliceMesh = new Mesh(new LatheGeometry(chaliceProfile, 48), goldMat);
  chaliceMesh.position.y = -0.76;
  trophyGroup.add(chaliceMesh);

  // Decorative waist collar ring
  const waistRing = new Mesh(new TorusGeometry(0.38, 0.028, 12, 36), brightGoldMat);
  waistRing.rotation.x = Math.PI / 2;
  waistRing.position.y = 0.19;
  trophyGroup.add(waistRing);

  // Twin curved torus handles
  const handleGeo = new TorusGeometry(0.31, 0.048, 16, 32, Math.PI * 1.15);
  const leftHandle = new Mesh(handleGeo, goldMat);
  leftHandle.position.set(-0.52, 0.53, 0);
  leftHandle.rotation.z = Math.PI * 0.44;
  trophyGroup.add(leftHandle);

  const rightHandle = new Mesh(handleGeo, goldMat);
  rightHandle.position.set(0.52, 0.53, 0);
  rightHandle.rotation.z = -Math.PI * 0.59;
  rightHandle.rotation.y = Math.PI;
  trophyGroup.add(rightHandle);

  // Rotating golden halo torus
  const haloMat = new MeshStandardMaterial({
    color: 0xffdc75,
    emissive: accent.clone().multiplyScalar(0.35),
    metalness: 0.85,
    roughness: 0.18,
  });
  const halo = new Mesh(new TorusGeometry(1.18, 0.03, 14, 64), haloMat);
  halo.position.set(0, 0.48, -0.18);
  root.add(halo);

  // 6 orbiting twinkling octahedron stars
  const starGeo = new OctahedronGeometry(0.11, 0);
  const starMatGold = new MeshBasicMaterial({ color: 0xffe894 });
  const starMatAccent = new MeshBasicMaterial({
    color: accent.clone().lerp(new Color(0xffffff), 0.35),
  });
  const stars: OrbitStar[] = [];

  for (let i = 0; i < 6; i++) {
    const mesh = new Mesh(starGeo, i % 2 === 0 ? starMatGold : starMatAccent);
    root.add(mesh);
    stars.push({
      mesh,
      radius: 1.16 + (i % 3) * 0.18,
      baseY: -0.05 + (i % 3) * 0.42,
      speed: 0.9 + (i % 2) * 0.25,
      phase: (i / 6) * Math.PI * 2,
      twinkleSpeed: 3.4 + (i % 3) * 1.1,
      baseScale: 0.72 + (i % 2) * 0.3,
    });
  }

  const RISE_DURATION = 1.6;

  return {
    update(elapsed: number, _loop: boolean): void {
      const riseProgress = clamp01(elapsed / RISE_DURATION);
      const spring = easeOutBack(riseProgress, 1.45);
      const bob = riseProgress >= 1 ? Math.sin((elapsed - RISE_DURATION) * 2.1) * 0.045 : 0;

      trophyGroup.position.y = -0.82 * (1 - spring) + bob;
      const trophyScale = 0.58 + 0.42 * spring;
      trophyGroup.scale.setScalar(Math.max(0.05, trophyScale));
      trophyGroup.rotation.y =
        (1 - easeOutCubic(riseProgress)) * -Math.PI * 1.15 + elapsed * 0.72;

      halo.rotation.z = elapsed * 0.55;
      halo.rotation.x = Math.sin(elapsed * 0.9) * 0.28 + 0.16;
      halo.rotation.y = Math.cos(elapsed * 0.7) * 0.22;
      halo.scale.setScalar(Math.max(0.05, 0.45 + 0.55 * spring));

      for (const star of stars) {
        const orbitAngle = star.phase + elapsed * star.speed;
        const twinkle = 0.62 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed * star.twinkleSpeed + star.phase));
        const r = star.radius * (0.5 + 0.5 * spring);
        star.mesh.position.set(
          Math.cos(orbitAngle) * r,
          star.baseY + Math.sin(elapsed * 1.8 + star.phase) * 0.16,
          Math.sin(orbitAngle) * r * 0.75
        );
        star.mesh.rotation.set(elapsed * 1.6, elapsed * 2.2 + star.phase, 0);
        star.mesh.scale.setScalar(Math.max(0.02, star.baseScale * twinkle * riseProgress));
      }
    },
  };
}

function buildCoinFountainScene(
  scene: Scene,
  camera: PerspectiveCamera,
  accent: Color
): SceneController {
  camera.position.set(0, 0.85, 5.25);
  camera.lookAt(0, 0.12, 0);

  scene.add(new AmbientLight(0xfff4d8, 0.78));

  const keyLight = new DirectionalLight(0xfff0cc, 2.4);
  keyLight.position.set(3.0, 5.2, 4.5);
  scene.add(keyLight);

  const rimLight = new DirectionalLight(0xc8e1ff, 1.05);
  rimLight.position.set(-3.8, 2.8, -3.0);
  scene.add(rimLight);

  const accentFill = new PointLight(accent, 1.7, 12);
  accentFill.position.set(0, 0.35, 2.2);
  scene.add(accentFill);

  const root = new Group();
  scene.add(root);

  // Shared coin geometry & materials
  const coinBodyGeo = new CylinderGeometry(0.265, 0.265, 0.064, 28);
  const coinRimGeo = new TorusGeometry(0.242, 0.024, 10, 28);
  const coinEmblemGeo = new OctahedronGeometry(0.088, 0);

  const goldFaceMat = new MeshStandardMaterial({
    color: 0xf4c44e,
    metalness: 0.85,
    roughness: 0.2,
  });
  const goldRimMat = new MeshStandardMaterial({
    color: 0xffe082,
    metalness: 0.9,
    roughness: 0.15,
  });

  const coins: CoinParticle[] = [];
  const coinConfigs: ReadonlyArray<{
    delay: number;
    vx: number;
    vy: number;
    vz: number;
    sx: number;
    sy: number;
    sz: number;
    rz: number;
  }> = [
    { delay: 0.0, vx: -0.25, vy: 5.75, vz: 0.35, sx: 8.2, sy: 6.4, sz: 2.1, rz: 0.2 },
    { delay: 0.03, vx: 0.38, vy: 5.55, vz: -0.22, sx: -7.6, sy: 7.2, sz: -1.8, rz: -0.3 },
    { delay: 0.06, vx: -1.05, vy: 5.18, vz: 0.28, sx: 6.8, sy: -6.1, sz: 3.1, rz: 0.5 },
    { delay: 0.08, vx: 1.12, vy: 5.28, vz: 0.18, sx: 7.1, sy: 8.0, sz: -2.4, rz: -0.4 },
    { delay: 0.11, vx: -1.52, vy: 4.78, vz: -0.35, sx: -8.5, sy: 5.8, sz: 2.6, rz: 0.7 },
    { delay: 0.14, vx: 1.56, vy: 4.86, vz: -0.25, sx: 7.9, sy: -7.3, sz: -2.9, rz: -0.6 },
    { delay: 0.17, vx: -0.68, vy: 5.9, vz: -0.48, sx: 9.1, sy: 6.9, sz: 1.7, rz: 0.35 },
    { delay: 0.2, vx: 0.72, vy: 5.82, vz: 0.45, sx: -6.9, sy: -8.2, sz: -1.9, rz: -0.25 },
    { delay: 0.23, vx: -1.28, vy: 4.55, vz: 0.55, sx: 7.4, sy: 5.4, sz: 2.8, rz: 0.6 },
    { delay: 0.26, vx: 1.32, vy: 4.62, vz: -0.52, sx: -8.1, sy: 7.5, sz: -2.2, rz: -0.5 },
    { delay: 0.29, vx: -0.14, vy: 5.25, vz: 0.62, sx: 6.4, sy: -6.7, sz: 1.5, rz: 0.1 },
    { delay: 0.32, vx: 0.18, vy: 5.08, vz: -0.6, sx: -7.2, sy: 6.1, sz: -2.1, rz: -0.15 },
  ];

  for (const cfg of coinConfigs) {
    const group = new Group();

    const body = new Mesh(coinBodyGeo, goldFaceMat);
    body.rotation.x = Math.PI / 2;
    group.add(body);

    const frontRim = new Mesh(coinRimGeo, goldRimMat);
    frontRim.position.z = 0.028;
    group.add(frontRim);

    const backRim = new Mesh(coinRimGeo, goldRimMat);
    backRim.position.z = -0.028;
    group.add(backRim);

    const emblem = new Mesh(coinEmblemGeo, goldRimMat);
    emblem.scale.set(1, 1, 0.34);
    group.add(emblem);

    group.position.set(0, -1.2, 0);
    group.visible = false;
    root.add(group);

    coins.push({
      group,
      delay: cfg.delay,
      vx: cfg.vx,
      vy: cfg.vy,
      vz: cfg.vz,
      spinX: cfg.sx,
      spinY: cfg.sy,
      spinZ: cfg.sz,
      initRotZ: cfg.rz,
    });
  }

  // 8 twinkling spark octahedrons
  const sparkGeo = new OctahedronGeometry(0.075, 0);
  const goldSpark = new Color(0xfff0a6);
  const accentSpark = accent.clone().lerp(new Color(0xffffff), 0.3);
  const sparks: SparkParticle[] = [];

  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + 0.25;
    const mat = new MeshBasicMaterial({
      color: i % 2 === 0 ? goldSpark : accentSpark,
      transparent: true,
      opacity: 0,
    });
    const mesh = new Mesh(sparkGeo, mat);
    mesh.visible = false;
    root.add(mesh);

    sparks.push({
      mesh,
      material: mat,
      vx: Math.cos(angle) * (1.35 + (i % 2) * 0.45),
      vy: 3.15 + (i % 3) * 0.65,
      vz: Math.sin(angle) * 0.85,
      spinX: 4.5 + i * 0.4,
      spinY: 3.8 + i * 0.5,
      baseScale: 0.72 + (i % 3) * 0.22,
      delay: 0.04 + i * 0.032,
    });
  }

  const DURATION = 1.4;
  const COIN_FLIGHT = 1.05;
  const GRAVITY = 8.4;

  return {
    update(elapsed: number, loop: boolean): void {
      const t = loop ? elapsed % DURATION : Math.min(elapsed, DURATION);

      for (const coin of coins) {
        const local = t - coin.delay;
        if (local >= 0 && local <= COIN_FLIGHT) {
          const p = local / COIN_FLIGHT;
          coin.group.visible = true;
          coin.group.position.set(
            coin.vx * local,
            -1.22 + coin.vy * local - 0.5 * GRAVITY * local * local,
            coin.vz * local
          );
          coin.group.rotation.set(
            coin.spinX * local,
            coin.spinY * local,
            coin.initRotZ + coin.spinZ * local
          );
          const enter = p < 0.08 ? p / 0.08 : 1;
          const exit = p > 0.78 ? 1 - (p - 0.78) / 0.22 : 1;
          coin.group.scale.setScalar(Math.max(0.01, enter * exit));
        } else {
          coin.group.visible = false;
        }
      }

      for (const spark of sparks) {
        const local = t - spark.delay;
        if (local >= 0 && local < 0.82) {
          const p = local / 0.82;
          const twinkle = 0.6 + 0.55 * (0.5 + 0.5 * Math.sin(local * 18 + spark.delay * 20));
          spark.mesh.visible = true;
          spark.mesh.position.set(
            spark.vx * local,
            -0.95 + spark.vy * local - 3.1 * local * local,
            spark.vz * local
          );
          spark.mesh.rotation.set(spark.spinX * local, spark.spinY * local, 0);
          spark.mesh.scale.setScalar(Math.max(0.01, spark.baseScale * twinkle * (1 - p * 0.65)));
          spark.material.opacity = (p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85) * 0.95;
        } else {
          spark.mesh.visible = false;
          spark.material.opacity = 0;
        }
      }
    },
  };
}

export const ThreeShowpiece: React.FC<ThreeShowpieceProps> = ({
  slotId,
  width = 210,
  height = 176,
  accentColor,
  loop = false,
  onError,
  className,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onErrorRef = useRef(onError);
  const loopRef = useRef(loop);

  onErrorRef.current = onError;
  loopRef.current = loop;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      onErrorRef.current?.();
      return;
    }

    let rafId = 0;
    let disposed = false;

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (!disposed) {
        onErrorRef.current?.();
      }
    };

    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    renderer.setPixelRatio(dpr);
    renderer.setSize(safeW, safeH, false);
    renderer.setClearColor(0x000000, 0);

    const scene = new Scene();
    const camera = new PerspectiveCamera(
      slotId === 'COIN_FOUNTAIN' ? 38 : 36,
      safeW / safeH,
      0.1,
      50
    );
    const accent = parseSafeColor(accentColor, 0xf5b942);

    let controller: SceneController;
    if (slotId === 'GAVEL_SLAM') {
      controller = buildGavelSlamScene(scene, camera, accent);
    } else if (slotId === 'WINNER_TROPHY') {
      controller = buildWinnerTrophyScene(scene, camera, accent);
    } else {
      controller = buildCoinFountainScene(scene, camera, accent);
    }

    let elapsed = 0;
    let lastTime = performance.now();

    controller.update(0, loopRef.current);
    renderer.render(scene, camera);

    const animate = (now: number) => {
      if (disposed) return;
      const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
      lastTime = now;
      elapsed += dt;

      controller.update(elapsed, loopRef.current);
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      disposeSceneResources(scene);
      renderer.dispose();
    };
  }, [slotId, width, height, accentColor]);

  const wrapperStyle: React.CSSProperties = {
    width,
    height,
    pointerEvents: 'none',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
  };

  return (
    <span
      className={['hero-3d-wrapper', className].filter(Boolean).join(' ')}
      style={wrapperStyle}
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        className="hero-3d-canvas"
        aria-hidden="true"
        style={{ width: '100%', height: '100%', pointerEvents: 'none', display: 'block' }}
      />
    </span>
  );
};

export default ThreeShowpiece;
