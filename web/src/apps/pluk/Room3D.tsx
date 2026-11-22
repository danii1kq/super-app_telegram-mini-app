import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';

/**
 * The room, in three dimensions.
 *
 * The tank is a real glass box standing on a real desk in a real room, seen from
 * a fixed camera. That is the whole point: a painted room can only ever show one
 * angle, and a tank you feed by hand wants depth, so the food falls through
 * water instead of sliding over a picture.
 *
 * Everything is built from primitives, so there are no model files to load and
 * the whole scene is a few hundred triangles. Lighting is one warm lamp and a
 * cool window, which is what gives it the cosy look without a single texture.
 */

type Props = { day: boolean };

/** Desk leg positions, as [x, z] pairs. */
const LEGS: readonly (readonly [number, number])[] = [
  [-1.5, -0.6], [1.5, -0.6], [-1.5, 0.6], [1.5, 0.6],
];

/** Window frame pieces, as [x, y, width, height]. */
const WINDOW_FRAME: readonly (readonly [number, number, number, number])[] = [
  [-1.1, 1.5, 0.06, 1.7],
  [1.1, 1.5, 0.06, 1.7],
  [0, 2.3, 2.3, 0.06],
  [0, 0.7, 2.3, 0.06],
];

/** The desk top, in world units. The tank stands on this plane. */
export const DESK_Y = 0;

function Desk() {
  // A slab with four legs, all boxes: cheap and it reads as furniture.
  return (
    <group>
      <mesh position={[0, DESK_Y - 0.06, 0]} receiveShadow>
        <boxGeometry args={[3.4, 0.12, 1.5]} />
        <meshStandardMaterial color="#b07a4a" roughness={0.75} />
      </mesh>
      {LEGS.map(([x, z], i) => (
        <mesh key={i} position={[x, DESK_Y - 1.05, z]} castShadow>
          <boxGeometry args={[0.14, 1.9, 0.14]} />
          <meshStandardMaterial color="#8a5c36" roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

function Room({ day }: { day: boolean }) {
  const wall = day ? '#f7e4c8' : '#4a3c36';
  const floor = day ? '#c99a68' : '#6b4a34';
  return (
    <group>
      {/* Back wall. */}
      <mesh position={[0, 1.2, -1.6]} receiveShadow>
        <boxGeometry args={[7, 5, 0.1]} />
        <meshStandardMaterial color={wall} roughness={0.95} />
      </mesh>
      {/* Floor. */}
      <mesh position={[0, -2.1, 0.6]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[7, 5]} />
        <meshStandardMaterial color={floor} roughness={0.9} />
      </mesh>
      {/* The window: a bright panel in the wall, with a frame. */}
      <mesh position={[0, 1.5, -1.54]}>
        <planeGeometry args={[2.2, 1.6]} />
        <meshBasicMaterial color={day ? '#cfeaf7' : '#20304a'} />
      </mesh>
      {WINDOW_FRAME.map(([x, y, w, h], i) => (
        <mesh key={i} position={[x, y, -1.52]}>
          <boxGeometry args={[w, h, 0.05]} />
          <meshStandardMaterial color={day ? '#fff6e6' : '#5a4a40'} />
        </mesh>
      ))}
      {/* A framed picture, so the wall is not blank. */}
      <mesh position={[-1.9, 1.6, -1.53]}>
        <boxGeometry args={[0.7, 0.9, 0.04]} />
        <meshStandardMaterial color={day ? '#c98a4e' : '#5a4030'} />
      </mesh>
      <mesh position={[-1.9, 1.6, -1.5]}>
        <planeGeometry args={[0.56, 0.76]} />
        <meshBasicMaterial color={day ? '#8fbf7a' : '#2e4438'} />
      </mesh>
    </group>
  );
}

/**
 * The tank.
 *
 * Four thin glass panes and a base, with the water as a slightly tinted volume
 * inside. Glass is transparent with a low roughness, so the room shows through
 * it the way a real tank does, and the water surface catches the lamp.
 */
function Lamp({ day }: { day: boolean }) {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    // A slow breath, so the light is alive rather than a constant.
    if (light.current) light.current.intensity = (day ? 1.5 : 2.6) + Math.sin(clock.getElapsedTime() * 0.9) * 0.18;
  });

  return (
    <group position={[-1.35, DESK_Y + 0.95, 0.25]}>
      <mesh castShadow>
        <coneGeometry args={[0.26, 0.3, 16, 1, true]} />
        <meshStandardMaterial color="#c0705a" roughness={0.6} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.22, 0]}>
        <cylinderGeometry args={[0.02, 0.02, 0.5, 8]} />
        <meshStandardMaterial color="#96503e" />
      </mesh>
      <pointLight ref={light} position={[0, -0.12, 0]} color="#ffd79a" distance={4} decay={2} />
    </group>
  );
}

/** The camera never moves: this is a diorama, not a game you orbit. */
function Rig() {
  const { camera } = useThree();
  useMemo(() => {
    // Slightly above the desk, looking at the middle of the tank's height, so
    // the desk edge lands low in the frame and the wall fills the top.
    camera.position.set(0, 0.62, 2.9);
    camera.lookAt(0, 0.42, 0);
  }, [camera]);
  return null;
}

export function Room3D({ day }: Props) {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: false }}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
    >
      <color attach="background" args={[day ? '#f3ddbe' : '#2e2622']} />
      <Rig />
      {/* The window light: cool and soft, from behind and above. */}
      <directionalLight
        position={[1.6, 2.6, 1.4]}
        intensity={day ? 2.1 : 0.5}
        color={day ? '#fff6e0' : '#8fa8d0'}
        castShadow
        shadow-mapSize={[1024, 1024]}
      />
      <ambientLight intensity={day ? 0.85 : 0.35} color={day ? '#fff2dd' : '#6a5a52'} />
      <Lamp day={day} />
      <Room day={day} />
      <Desk />
    </Canvas>
  );
}
