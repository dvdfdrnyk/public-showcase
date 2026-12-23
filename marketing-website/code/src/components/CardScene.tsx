import { useRef, useMemo, useEffect, Suspense } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, useTexture } from "@react-three/drei";
import * as THREE from "three";

// Module-level mouse state — updated from window listener, consumed in useFrame
const mouse = { x: 0, y: 0 };
const idleTimer = new THREE.Timer();
let lastMoveElapsed = -1; // THREE.Timer elapsed seconds at last move — negative means no movement yet
const IDLE_DELAY_S = 1.5; // inactivity threshold before return-to-rest begins
const IDLE_BLEND_S = 0.9; // duration over which mouse influence fades to 0

// Horizontal position of the card on desktop — fraction of the frustum half-width
// to offset from center. 0 = centered, higher = further right. Raise to push the
// card right, lower to pull it left. Mobile breakpoints (< 425px) always use 0.
const CARD_X_FRAC = 0.185;

// Card dimensions — credit card aspect ratio (85.6mm × 53.98mm = 1.586:1)
const CARD_W = 2.4;
const CARD_H = CARD_W / 1.586; // ≈ 1.513
const CARD_D = 0.022; // thin but edge still visible at tilt angles
const CARD_R = 0.09; // corner radius — ~3.7% of card width, matches real credit card spec

// ── Card geometry ────────────────────────────────────────────────────────────
// ExtrudeGeometry from a rounded 2D Shape. Unlike RoundedBox, this decouples
// corner radius (CARD_R, purely 2D) from card thickness (CARD_D, Z extrusion),
// so both can be set independently without the radius ≤ depth/2 constraint.
function createCardGeometry(): THREE.ExtrudeGeometry {
  const x = -CARD_W / 2;
  const y = -CARD_H / 2;
  const w = CARD_W;
  const h = CARD_H;
  const r = CARD_R;

  const shape = new THREE.Shape();
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);

  return new THREE.ExtrudeGeometry(shape, {
    depth: CARD_D,
    bevelEnabled: false,
  });
}

// ─── Camera fit ──────────────────────────────────────────────────────────────
// Adjusts camera distance whenever the canvas resizes so the card always fits
// within the WebGL viewport. On desktop (wide aspect) the camera stays at the
// designed z=4.5. On portrait/square canvases (mobile) it backs out further so
// the card's corners and tilt animation never clip against the canvas boundary.
function CameraFit() {
  const { camera, size } = useThree();
  useEffect(() => {
    let z: number;
    if (size.width >= 1150) z = 4.1;
    else if (size.width >= 880) z = 4.7;
    else if (size.width >= 660) z = 5.7;
    else if (size.width >= 600) z = 7.1;
    else if (size.width >= 425) z = 8.9;
    else z = 5.9;
    // Scale z bidirectionally with viewport height so the card responds to browser zoom
    // in both directions. At 100% zoom on a 900px-tall screen the ratio is 1.0
    // (baseline). Zooming IN shrinks size.height → ratio < 1.0 → camera moves closer
    // → card fills more of the canvas → card appears larger, matching the scale-up of
    // surrounding HTML elements. Zooming OUT raises size.height → ratio > 1.0 →
    // camera backs out → card shrinks at the same rate as HTML.
    // Floor at 0.55: prevents the camera from getting dangerously close at extreme
    // zoom levels (> ~2.5× on a 900px screen).
    if (size.width >= 425) z *= Math.max(0.55, size.height / 900);
    (camera as THREE.PerspectiveCamera).position.setZ(z);
    camera.updateProjectionMatrix();
  }, [size, camera]);
  return null;
}

// ── Soft clamp ───────────────────────────────────────────────────────────────
// Uses tanh to asymptotically approach min/max — output compresses toward the
// limit rather than snapping into it, giving a natural deceleration feel.
// hardness: higher = closer to a hard clamp, lower = more gradual compression.
function softClamp(
  value: number,
  min: number,
  max: number,
  hardness = 2,
): number {
  const mid = (min + max) / 2;
  const half = (max - min) / 2;
  return mid + Math.tanh((value - mid) / (half / hardness)) * half;
}

// ─── Card mesh ───────────────────────────────────────────────────────────────
function CardMesh({ onReady }: { onReady?: () => void }) {
  const groupRef = useRef<THREE.Group>(null!);
  const targetQuat = useRef(new THREE.Quaternion());
  const eulerScratch = useRef(new THREE.Euler());
  const { size, camera } = useThree();

  // Resting rotation — card pose when the mouse is at (0,0) / not moving.
  // These are the levers for the default angle. REST_X tilts up/down, REST_Y tilts left/right.
  const REST_X = -0.16;
  const REST_Y = 0.32;

  // Target x/y offsets — updated on resize, lerped toward in useFrame.
  const targetX = useRef(0);
  const targetY = useRef(0);
  const baseY = useRef(0); // lerped position, float is added on top each frame
  const idlePhaseRef = useRef(0); // sine phase — only advances while mouse is idle
  const wasMousingRef = useRef(true); // detects mouse-active → idle edge for phase sync
  useEffect(() => {
    // Compute the frustum half-width at the card's depth plane so targetX scales
    // with the viewport. A fixed world-space value drifts toward center as the
    // canvas grows wider (zoom-out / large monitors). Keeping targetX at a fixed
    // fraction of halfW holds the card at ~65% from the left edge on all widths.
    const cam = camera as THREE.PerspectiveCamera;
    const fovRad = cam.fov * (Math.PI / 180);
    const halfH = Math.tan(fovRad / 2) * cam.position.z;
    const halfW = halfH * (size.width / size.height);

    if (size.width >= 1150) {
      targetX.current = halfW * CARD_X_FRAC;
      targetY.current = 0;
    } else if (size.width >= 880) {
      targetX.current = halfW * CARD_X_FRAC;
      targetY.current = 0;
    } else if (size.width >= 768) {
      targetX.current = halfW * CARD_X_FRAC;
      targetY.current = -0.23;
    } else if (size.width >= 640) {
      targetX.current = halfW * CARD_X_FRAC;
      targetY.current = 0;
    } else if (size.width >= 600) {
      targetX.current = halfW * CARD_X_FRAC;
      targetY.current = 0.32;
    } else if (size.width >= 425) {
      targetX.current = 0;
      targetY.current = 1.45;
    } else {
      targetX.current = 0;
      targetY.current = 0.17;
    }
  }, [size, camera]);

  // Snap to responsive position + resting quaternion on first mount.
  // The size effect above runs first (same mount cycle, defined first), so
  // targetX/Y are already set when this fires. Without this snap, useFrame
  // lerps from world-space (0, 0) toward the target — visible as a left-to-right
  // slide during the card's opacity fade-in.
  useEffect(() => {
    const g = groupRef.current;
    if (!g) return;
    g.position.x = targetX.current;
    g.position.y = targetY.current;
    baseY.current = targetY.current;
    eulerScratch.current.set(REST_X, REST_Y, 0, "YXZ");
    g.quaternion.setFromEuler(eulerScratch.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // useTexture suspends until all images are ready — hooks below this line only
  // run after textures have fully loaded. Both normal maps are pre-baked static
  // WebPs:
  //   brushNormal      — brushed-metal stripe pattern used on the body.
  //   engravingNormal  — Whiteout composite of the engraving (Sobel of the
  //                      blurred height field) and the brush, pre-scaled to
  //                      the face's prior 0.45/0.04 normalScale. Eliminates
  //                      the runtime createEngravingBumpMap() pixel loop AND
  //                      cuts face fragment cost from 5 samples → 1.
  //                      Re-bake via /public/_bake-engraving-normal.html.
  const [rawTex, brushNormal, engravingNormal] = useTexture([
    "/card/standard-card-engraved-web.webp",
    "/card/brush-normal.png",
    "/card/standard-card-engraving-normal.png",
  ]);

  // Set correct color spaces. Normal maps encode direction vectors, not
  // colour — must be linear (no gamma). useTexture loads WebP as sRGB by
  // default, which would corrupt the normal values.
  const { cardGeo } = useMemo(() => {
    rawTex.colorSpace = THREE.SRGBColorSpace;
    rawTex.needsUpdate = true;
    brushNormal.colorSpace = THREE.NoColorSpace;
    brushNormal.wrapS = brushNormal.wrapT = THREE.RepeatWrapping;
    brushNormal.needsUpdate = true;
    engravingNormal.colorSpace = THREE.NoColorSpace;
    engravingNormal.needsUpdate = true;
    return {
      cardGeo: createCardGeometry(),
    };
  }, [rawTex, brushNormal, engravingNormal]);

  // Notify parent that the card is ready — fires once after useTexture resolves
  // and Three.js geometry/textures are committed to the scene graph.
  // Hero wraps the GSAP fade in requestAnimationFrame so R3F gets one frame to
  // draw the card to the canvas before it becomes visible.
  useEffect(() => {
    onReady?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, delta) => {
    const g = groupRef.current;
    if (!g) return;
    // Mouse influence fades to 0 after IDLE_DELAY_S of no movement.
    // lastMoveElapsed < 0 means no mousemove ever fired (mobile) — always idle.
    idleTimer.update();
    const secSince =
      lastMoveElapsed < 0 ? Infinity : idleTimer.getElapsed() - lastMoveElapsed;
    const idleFactor =
      lastMoveElapsed < 0
        ? 1
        : Math.min(1, Math.max(0, (secSince - IDLE_DELAY_S) / IDLE_BLEND_S));

    const isMouseActive = idleFactor < 0.01;
    const fullyIdle = idleFactor >= 1.0;

    // Phase sync: on the first idle frame, set phase so sin(phase)*0.18 matches
    // the card's current mouse-driven Y offset (mouse.x * 0.32). This means the
    // sine contribution and the fading mouse contribution sum to a constant Y
    // target throughout the blend — no direction reversal regardless of which
    // side of center the cursor stopped on.
    if (isMouseActive) {
      wasMousingRef.current = true;
    } else if (wasMousingRef.current) {
      idlePhaseRef.current = Math.asin(
        Math.max(-1, Math.min(1, (mouse.x * 0.32) / 0.18)),
      );
      wasMousingRef.current = false;
    }

    // Phase advances only once fully idle — during blend the phase is held fixed
    // so the Y target is constant (mouse fade-out and sine fade-in cancel out)
    // rather than a moving target that causes a diagonal-then-horizontal 2-motion.
    if (fullyIdle) idlePhaseRef.current += delta * 0.4;

    const mx = mouse.x * (1 - idleFactor);
    const my = mouse.y * (1 - idleFactor);
    // Sine scales with idleFactor during blend, but at a FIXED phase — so
    // mx*0.32*(1-f) + sin(phase)*0.18*f == mouse.x*0.32 (constant) for |mouse.x*0.32| ≤ 0.18.
    const idleRotY = Math.sin(idlePhaseRef.current) * 0.18 * idleFactor;
    // Soft-clamp the lerp target so the card decelerates as it approaches limits
    const tY = softClamp(
      mx * 0.32 + REST_Y + idleRotY,
      REST_Y - 0.48,
      REST_Y + 0.26,
    );
    const tX = softClamp(-my * 0.18 + REST_X, REST_X - 0.16, REST_X + 0.2);
    // Compound rotation via quaternion slerp — single shortest-arc tilt instead
    // of two independent axis lerps. YXZ order: yaw (Y) applied before pitch (X),
    // matching natural card-hold orientation.
    eulerScratch.current.set(tX, tY, 0, "YXZ");
    targetQuat.current.setFromEuler(eulerScratch.current);
    g.quaternion.slerp(targetQuat.current, 0.048);
    // Lerp base toward responsive y offset, no vertical bob
    baseY.current += (targetY.current - baseY.current) * 0.06;
    g.position.y = baseY.current;
    // Lerp x toward responsive target (desktop: shifted right, mobile: centered)
    g.position.x += (targetX.current - g.position.x) * 0.06;
  });

  return (
    <group ref={groupRef}>
      {/* ── Card body ──────────────────────────────────────────────────────────
          ExtrudeGeometry from a rounded 2D Shape — corner radius is independent
          of card thickness so both can be dialed freely. Centered on Z by
          offsetting position by -CARD_D/2 (extrude goes 0 → CARD_D). */}
      <mesh geometry={cardGeo} position={[0, 0, -CARD_D / 2]}>
        <meshStandardMaterial
          color="#0d0d0d"
          metalness={0.97}
          roughness={0.18}
          normalMap={brushNormal}
          normalScale={new THREE.Vector2(0.8, 0.06)}
          envMapIntensity={1.2}
        />
      </mesh>

      {/* ── Card face ──────────────────────────────────────────────────────────
          Full card dimensions; white background stripped via alphaTest.
          normalMap is the pre-baked engraving + brush composite (Whiteout-
          blended at bake time so the face material samples ONE texture instead
          of the prior normalMap=brushNormal + bumpMap=engravingBump combo).
          Engraving baked at strength 10, brush component pre-scaled to
          0.45/0.04. Adjust runtime overall intensity via normalScale below;
          re-bake via /public/_bake-engraving-normal.html. */}
      <mesh position={[0, 0, CARD_D / 2 + 0.0008]}>
        <planeGeometry args={[CARD_W, CARD_H]} />
        <meshStandardMaterial
          map={rawTex}
          normalMap={engravingNormal}
          normalScale={new THREE.Vector2(1.0, 1.0)}
          metalness={0.82}
          roughness={0.22}
          transparent
          alphaTest={0.05}
          envMapIntensity={1.6}
        />
      </mesh>
    </group>
  );
}

// ─── Frame driver ────────────────────────────────────────────────────────────
// With frameloop="demand", R3F only renders when invalidate() is called.
// This component sustains the loop while the canvas is in the viewport and
// stops demanding frames once it has scrolled sufficiently off-screen.
function FrameDriver({ isVisibleRef }: { isVisibleRef: { current: boolean } }) {
  const { invalidate } = useThree();
  useFrame(() => {
    if (isVisibleRef.current) invalidate();
  });
  return null;
}

// ─── Scene root ──────────────────────────────────────────────────────────────
export default function CardScene({ onReady }: { onReady?: () => void }) {
  const isVisibleRef = useRef(true);
  const invalidateFnRef = useRef<() => void>(() => {});
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      // Normalize to [-1, 1] across the full viewport
      mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
      idleTimer.update();
      lastMoveElapsed = idleTimer.getElapsed();
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  // Pause the R3F render loop when the hero has scrolled far enough off-screen.
  // rootMargin extends the detection zone 1600px above the viewport so the card
  // keeps rendering while the user is in the Features section (can scroll back up),
  // but stops once they go further down into Protocol or beyond.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        isVisibleRef.current = entry.isIntersecting;
        if (entry.isIntersecting) invalidateFnRef.current();
      },
      { rootMargin: "1600px 0px 0px 0px", threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} style={{ width: "100%", height: "100%" }}>
      <Canvas
        camera={{ position: [0, 0, 4.5], fov: 42 }}
        frameloop="demand"
        onCreated={({ invalidate }) => {
          invalidateFnRef.current = invalidate;
          invalidate();
        }}
        gl={{
          antialias: true,
          alpha: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.6, // master brightness — raise/lower this first when tuning
        }}
        dpr={[1, 2]}
      >
        <FrameDriver isVisibleRef={isVisibleRef} />
        {/* Ambient — lifts the dark metal base without washing it out */}
        <ambientLight intensity={0.18} />

        {/* Key light — top-right, pulled wide so it catches the face at all tilt angles */}
        <directionalLight
          position={[5, 5, 4]}
          intensity={0.8}
          color="#F4F0EA"
        />

        {/* Secondary fill — top-left, softer, ensures the card is lit when tilted left */}
        <directionalLight
          position={[-4, 4, 3]}
          intensity={0.35}
          color="#EEF0F4"
        />

        {/* Bottom rim — neutral tone so tilting the card down doesn't produce a colour cast */}
        <directionalLight
          position={[2, -4, 3]}
          intensity={0.32}
          color="#E8EAE8"
        />

        {/* Lower-front fill — catches the card face when tilted downward; kept dim to avoid washing out the face-up look */}
        <directionalLight
          position={[0, -3, 5]}
          intensity={0.28}
          color="#C8D0DC"
        />

        {/* Custom environment — city upper-hemisphere character, neutral lower (no warm floor bounce).
          resolution={128} is sufficient for env map quality on a card-sized metallic surface. */}
        <Environment resolution={128}>
          {/* Sky dome — broad cool blue-white fills the entire upper hemisphere */}
          <Lightformer
            intensity={1}
            color="#C8DCF8"
            position={[0, 8, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[20, 20, 1]}
          />
          {/* Front upper facade — faces the card directly, main specular source on the face */}
          <Lightformer
            intensity={0.6}
            color="#EEF2FF"
            position={[0, 3, 8]}
            scale={[20, 8, 1]}
          />
          {/* Right side fill — cool city ambient, catches right-edge tilt */}
          <Lightformer
            intensity={0.8}
            color="#C8D4F0"
            position={[8, 2, 0]}
            rotation={[0, -Math.PI / 2, 0]}
            scale={[10, 10, 1]}
          />
          {/* Left side fill */}
          <Lightformer
            intensity={0.5}
            color="#D0D8F0"
            position={[-8, 2, 0]}
            rotation={[0, Math.PI / 2, 0]}
            scale={[10, 10, 1]}
          />
          {/* Rear upper — subtle cool backlight, lifts edge and corner detail on back tilt */}
          <Lightformer
            intensity={0.4}
            color="#B8C8E8"
            position={[0, 3, -8]}
            scale={[20, 8, 1]}
          />
          {/* Lower hemisphere — dark cool-neutral tone, no warmth but visible enough to avoid pure black */}
          <Lightformer
            intensity={0.75}
            color="#8090A0"
            position={[0, -8, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={[20, 20, 1]}
          />
          {/* Lower-front fill — env map counterpart to the directional below; large scale = wide diffuse spread across face when card tilts down */}
          <Lightformer
            intensity={0.15}
            color="#B8C4D4"
            position={[1, -2, 6]}
            scale={[100, 50, 1]}
          />
        </Environment>

        {/* Backs the camera out on portrait/square canvases so the card never clips */}
        <CameraFit />

        {/* Suspense required because useTexture is async (suspense-based loader).
          CardMesh calls onReady in a useEffect once the texture is committed. */}
        <Suspense fallback={null}>
          <CardMesh onReady={onReady} />
        </Suspense>
      </Canvas>
    </div>
  );
}

/*
 * ─── TUNING REFERENCE ────────────────────────────────────────────────────────
 *
 * Engraving + face brush:  normalScale on face material (default 1.0 / 1.0)
 *                          — overall intensity of the pre-baked composite. For
 *                          per-effect tuning (engraving strength vs brush
 *                          scales), re-bake via /public/_bake-engraving-normal.html.
 * Body brush intensity:    normalScale on body material (default 0.8 / 0.06)
 *                          — increase X for more pronounced horizontal highlight.
 * Card thickness:          CARD_D (default 0.022) — affects edge visibility on tilt
 * Corner radius:           CARD_R (default 0.09)  — affects rounded edge profile
 * Tilt sensitivity:        the 0.32 / 0.18 mouse multipliers in useFrame
 *
 * ─── CARD FACE ASSET ─────────────────────────────────────────────────────────
 *
 * Current texture: /public/card/standard-card-engraved-web.webp (4096 × 2582 px RGBA)
 * Source chain: original render → white bg removed → 8× AI upscale (Upscayl
 *               Real-ESRGAN, 300 dpi) → downsampled to 4096 px for WebGL.
 *
 * To swap for a future Figma export: drop PNG (RGBA, no white bg) into /public/,
 * update the useTexture() path, then re-bake the engraving composite via the
 * bake page (uses this source as input).
 * ─────────────────────────────────────────────────────────────────────────────
 */
