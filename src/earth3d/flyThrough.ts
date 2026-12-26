import * as THREE from 'three';

export const FLY_THROUGH_SECONDS = 34;

export type FlyThroughInput = {
  /** Spacecraft position, unit velocity direction and unit Sun direction, all in the scene frame with Earth at the origin. */
  spacecraft: THREE.Vector3;
  velocity: THREE.Vector3;
  sun: THREE.Vector3;
  earthRadius: number;
  /** Radius of the drawn spacecraft, so the close shots fit any design. */
  spacecraftRadius: number;
  name: string;
};

type Shot = { caption: string; camera: THREE.Vector3; target: THREE.Vector3 };

/** The six views the camera passes through. They follow the live orbit and Sun, so they are rebuilt every frame. */
export function flyThroughShots({ spacecraft, velocity, sun, earthRadius, spacecraftRadius, name }: FlyThroughInput): Shot[] {
  const up = spacecraft.clone().normalize();
  const side = new THREE.Vector3().crossVectors(velocity, up).normalize();
  // Look at the spacecraft from its lit side.
  if (side.dot(sun) < 0) side.negate();
  const near = spacecraftRadius * 3.4;
  const from = (forward: number, upward: number, sideways: number) => spacecraft.clone()
    .addScaledVector(velocity, forward * near).addScaledVector(up, upward * near).addScaledVector(side, sideways * near);
  const sunSide = new THREE.Vector3().crossVectors(sun, new THREE.Vector3(0, 1, 0)).normalize();
  const origin = new THREE.Vector3();
  return [
    { caption: 'The sunlit side of Earth', camera: sun.clone().addScaledVector(sunSide, 0.55).setY(sun.y + 0.3).normalize().multiplyScalar(earthRadius * 3.4), target: origin.clone() },
    { caption: `Coming up behind ${name}`, camera: from(-1.5, 1.1, 0.5), target: spacecraft.clone() },
    { caption: `Alongside ${name}`, camera: from(0.1, 0.45, 1.1), target: spacecraft.clone() },
    { caption: 'Looking back along the orbit', camera: from(1.3, 0.8, 0.5), target: spacecraft.clone().addScaledVector(velocity, -spacecraftRadius) },
    { caption: 'The edge of night, with the Sun behind the air', camera: sun.clone().multiplyScalar(-0.86).addScaledVector(sunSide, 0.52).setY(sun.y * -0.86 + 0.12).normalize().multiplyScalar(earthRadius * 2.3), target: sunSide.clone().multiplyScalar(earthRadius * 0.7) },
    { caption: 'The whole orbit', camera: sun.clone().multiplyScalar(0.35).addScaledVector(sunSide, 0.9).setY(0.45).normalize().multiplyScalar(earthRadius * 3.6), target: origin.clone() },
  ];
}

/** Pushes a camera position out of Earth, so no path can cut through the ground. */
export function keepAboveGround(position: THREE.Vector3, earthRadius: number, clearance = 1.06) {
  const minimum = earthRadius * clearance;
  if (position.lengthSq() < minimum * minimum) position.setLength(minimum);
  return position;
}

/** Camera pose at a moment of the fly-through. With reduced motion the camera holds each view and cuts to the next. */
export function flyThroughPose(input: FlyThroughInput, elapsedSeconds: number, holdViews = false) {
  const shots = flyThroughShots(input);
  const progress = THREE.MathUtils.clamp(elapsedSeconds / FLY_THROUGH_SECONDS, 0, 1) * (shots.length - (holdViews ? 0 : 1));
  const index = Math.min(shots.length - 1, Math.floor(holdViews ? progress : progress + 0.5));
  const caption = shots[index].caption;
  if (holdViews) return { ...shots[index], camera: keepAboveGround(shots[index].camera, input.earthRadius) };
  const leg = Math.min(shots.length - 2, Math.floor(progress));
  // Slow down at each view and move quickly between them.
  const f = THREE.MathUtils.smootherstep(progress - leg, 0, 1);
  // Swing around Earth instead of cutting straight across it.
  const [start, end] = [shots[leg].camera, shots[leg + 1].camera];
  const turn = new THREE.Quaternion().setFromUnitVectors(start.clone().normalize(), end.clone().normalize());
  const camera = start.clone().applyQuaternion(new THREE.Quaternion().slerp(turn, f)).setLength(THREE.MathUtils.lerp(start.length(), end.length(), f));
  return { caption, camera: keepAboveGround(camera, input.earthRadius), target: shots[leg].target.clone().lerp(shots[leg + 1].target, f) };
}
