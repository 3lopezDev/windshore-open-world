// Smooth third-person orbit camera with dynamic FOV, terrain clearance, and screenshot framing override.

import { clamp, lerp, lerpAngle } from './math.js';
import { getTerrainHeight } from './worldData.js';

export class CameraController {
  constructor() {
    this.yaw = 0.2;
    this.pitch = 0.26;
    this.distance = 11.5;
    this.fovDeg = 54;
    this.pos = [0, 12, 20];
    this.target = [0, 6, 0];
    this.override = null; // used cleanly by title orbit or screenshot setup
  }

  setOverride(pos, target, fovDeg = 54) {
    this.override = { pos, target, fovDeg };
  }

  clearOverride() {
    this.override = null;
  }

  update(dt, input, anchorX, anchorY, anchorZ, headingYaw, speed, inVehicle, boosting) {
    if (this.override) {
      this.pos = this.override.pos;
      this.target = this.override.target;
      this.fovDeg = this.override.fovDeg;
      return;
    }

    // Manual mouse orbit
    this.yaw -= input.mouseDX * 0.0046;
    this.pitch = clamp(this.pitch + input.mouseDY * 0.0038, 0.08, 1.08);
    this.distance = clamp(this.distance + input.wheelDelta * 1.15, 6.2, 24.0);

    // Gentle auto-follow behind rover or fast-moving player when not dragging mouse
    const dragging = input.dragging || Math.abs(input.mouseDX) > 0.5;
    if (!dragging && inVehicle && Math.abs(speed) > 2.0) {
      this.yaw = lerpAngle(this.yaw, headingYaw + Math.PI, clamp(dt * 3.8, 0, 1));
    }

    const targetDist = inVehicle ? clamp(12.2 + Math.abs(speed) * 0.14, 11.0, 17.5) : 10.2;
    const dist = lerp(this.distance, targetDist, clamp(dt * 3.0, 0, 1));
    this.distance = dist;

    const targetFov = inVehicle ? (boosting ? 68 : 58 + Math.min(8, Math.abs(speed) * 0.2)) : 54;
    this.fovDeg = lerp(this.fovDeg, targetFov, clamp(dt * 5.0, 0, 1));

    const lookAtY = anchorY + (inVehicle ? 2.1 : 1.9);
    const ex = anchorX + Math.sin(this.yaw) * Math.cos(this.pitch) * dist;
    const ez = anchorZ + Math.cos(this.yaw) * Math.cos(this.pitch) * dist;
    let ey = lookAtY + Math.sin(this.pitch) * dist;

    // Never clip below terrain
    const th = getTerrainHeight(ex, ez);
    if (ey < th + 1.45) ey = th + 1.45;

    const smooth = clamp(dt * 8.5, 0, 1);
    this.target = [
      lerp(this.target[0], anchorX, smooth),
      lerp(this.target[1], lookAtY, smooth),
      lerp(this.target[2], anchorZ, smooth),
    ];
    this.pos = [
      lerp(this.pos[0], ex, smooth),
      lerp(this.pos[1], ey, smooth),
      lerp(this.pos[2], ez, smooth),
    ];
  }
}
