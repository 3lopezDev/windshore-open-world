// Wind-Skiff Dune Rover physics: responsive arcade handling, boost thrusters, drift, suspension tilt, and dust plumes.

import { clamp, lerp, v3Cross, v3Normalize } from './math.js';
import { SEA_LEVEL, WORLD_HALF_SIZE, getGroundHeight } from './worldData.js';

export class RoverVehicle {
  constructor(x, z, yaw = 0) {
    this.x = x;
    this.z = z;
    this.y = getGroundHeight(x, z);
    this.yaw = yaw;
    this.speed = 0;
    this.vy = 0;
    this.steerAngle = 0;
    this.wheelSpin = 0;
    this.boost = 1.0;
    this.boosting = false;
    this.drifting = false;
    this.grounded = true;
    this.right = [1, 0, 0];
    this.up = [0, 1, 0];
    this.forward = [0, 0, 1];
    this._updateBasis(1);
  }

  teleport(x, z, yaw = this.yaw) {
    this.x = x;
    this.z = z;
    this.y = getGroundHeight(x, z);
    this.yaw = yaw;
    this.speed = 0;
    this.vy = 0;
    this._updateBasis(1);
  }

  _updateBasis(blend) {
    const f0x = Math.sin(this.yaw);
    const f0z = Math.cos(this.yaw);
    const r0x = Math.cos(this.yaw);
    const r0z = -Math.sin(this.yaw);

    // 4-point terrain height sampling for authentic suspension pitch & roll
    const hF = getGroundHeight(this.x + f0x * 1.5, this.z + f0z * 1.5);
    const hB = getGroundHeight(this.x - f0x * 1.5, this.z - f0z * 1.5);
    const hR = getGroundHeight(this.x + r0x * 1.0, this.z + r0z * 1.0);
    const hL = getGroundHeight(this.x - r0x * 1.0, this.z - r0z * 1.0);

    const targetF = v3Normalize([f0x * 3.0, clamp(hF - hB, -1.8, 1.8), f0z * 3.0]);
    const targetR = v3Normalize([r0x * 2.0, clamp(hR - hL, -1.2, 1.2), r0z * 2.0]);
    const targetU = v3Normalize(v3Cross(targetF, targetR));
    const fixedR = v3Normalize(v3Cross(targetU, targetF));

    this.forward = v3Normalize([
      lerp(this.forward[0], targetF[0], blend),
      lerp(this.forward[1], targetF[1], blend),
      lerp(this.forward[2], targetF[2], blend),
    ]);
    this.up = v3Normalize([
      lerp(this.up[0], targetU[0], blend),
      lerp(this.up[1], targetU[1], blend),
      lerp(this.up[2], targetU[2], blend),
    ]);
    this.right = v3Normalize([
      lerp(this.right[0], fixedR[0], blend),
      lerp(this.right[1], fixedR[1], blend),
      lerp(this.right[2], fixedR[2], blend),
    ]);
  }

  update(dt, input, occupied, particles) {
    const axes = occupied ? input.getMoveAxes() : { x: 0, z: 0 };
    const throttle = axes.z;
    const steerInput = -axes.x;

    this.drifting = occupied && input.isDown('Space') && Math.abs(this.speed) > 8;
    const wantsBoost = occupied && (input.isDown('ShiftLeft') || input.isDown('ShiftRight')) && throttle > 0 && this.boost > 0.05;
    this.boosting = wantsBoost;

    if (this.boosting) {
      this.boost = Math.max(0, this.boost - dt * 0.28);
    } else {
      this.boost = Math.min(1, this.boost + dt * 0.16);
    }

    const maxSpeed = this.boosting ? 35.0 : 24.5;
    const accelRate = this.boosting ? 34.0 : 18.5;

    if (throttle > 0.05) {
      this.speed += throttle * accelRate * dt;
    } else if (throttle < -0.05) {
      this.speed += throttle * 20.0 * dt;
    } else {
      // Smooth coasting drag
      this.speed *= Math.pow(occupied ? 0.96 : 0.88, dt * 60);
    }

    if (this.drifting) this.speed *= Math.pow(0.985, dt * 60);
    this.speed = clamp(this.speed, -11.0, maxSpeed);

    // Responsive steering scaled softly with speed
    this.steerAngle = lerp(this.steerAngle, steerInput * 0.42, clamp(dt * 10, 0, 1));
    const speedFactor = clamp(Math.abs(this.speed) / 8.5, 0, 1);
    const turnDir = this.speed >= -0.2 ? 1 : -1;
    const driftBonus = this.drifting ? 1.48 : 1.0;
    this.yaw += steerInput * 1.95 * driftBonus * speedFactor * turnDir * dt;

    // Move along yaw heading
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    this.x += fx * this.speed * dt;
    this.z += fz * this.speed * dt;

    const limit = WORLD_HALF_SIZE - 35;
    this.x = clamp(this.x, -limit, limit);
    this.z = clamp(this.z, -limit, limit);

    // Keep rover afloat gently if crossing shallow water
    const groundY = getGroundHeight(this.x, this.z);
    const minY = Math.max(groundY, SEA_LEVEL - 0.15);
    if (groundY < SEA_LEVEL - 0.25) {
      this.speed *= Math.pow(0.965, dt * 60);
    }

    this.vy -= 26.0 * dt;
    this.y += this.vy * dt;
    if (this.y <= minY) {
      this.y = minY;
      this.vy = 0;
      this.grounded = true;
    } else if (this.y > minY + 0.35) {
      this.grounded = false;
    }

    this.wheelSpin += (this.speed / 0.62) * dt;
    this._updateBasis(clamp(dt * 8.5, 0, 1));

    // Particles: billowing sunlit dust & boost exhaust flame cones
    if (occupied && Math.abs(this.speed) > 4.5 && this.grounded) {
      const dustRate = (this.drifting || this.boosting) ? 38 : Math.abs(this.speed) * 0.9;
      if (Math.random() < dt * dustRate) {
        const rearX = this.x - fx * 1.7;
        const rearZ = this.z - fz * 1.7;
        const rx = Math.cos(this.yaw);
        const rz = -Math.sin(this.yaw);
        const side = Math.random() > 0.5 ? 0.85 : -0.85;
        particles.emitDustBurst(rearX + rx * side, this.y, rearZ + rz * side, 1, 0.5, this.boosting ? 2.5 : 1.9);
      }
    }
    if (this.boosting) {
      const rearX = this.x - fx * 2.15;
      const rearZ = this.z - fz * 2.15;
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);
      particles.emitBoostFlame(rearX - rx * 0.5, this.y + 0.78, rearZ - rz * 0.5, fx, fz);
      particles.emitBoostFlame(rearX + rx * 0.5, this.y + 0.78, rearZ + rz * 0.5, fx, fz);
    }
  }
}
