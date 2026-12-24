// On-foot Wayfarer controller: smooth movement, sprint stamina, jump with coyote time, and deployable Sky-Glider.

import { clamp, lerp, lerpAngle } from './math.js';
import { SEA_LEVEL, WORLD_HALF_SIZE, getGroundHeight } from './worldData.js';

export class PlayerController {
  constructor(x, z, yaw = 0) {
    this.x = x;
    this.z = z;
    this.y = getGroundHeight(x, z);
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = yaw;
    this.speed = 0;
    this.grounded = true;
    this.gliding = false;
    this.sprinting = false;
    this.stamina = 1.0;
    this.coyoteTimer = 0;
    this.jumpBuffer = 0;
    this.walkPhase = 0;
    this.scarfWave = 0;
    this.inWater = false;
  }

  teleport(x, z, yaw = this.yaw) {
    this.x = x;
    this.z = z;
    this.y = getGroundHeight(x, z);
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = yaw;
    this.grounded = true;
    this.gliding = false;
  }

  update(dt, input, cameraYaw, particles) {
    const axes = input.getMoveAxes();
    const hasInput = Math.hypot(axes.x, axes.z) > 0.05;

    // Camera-relative movement direction
    const fwdX = -Math.sin(cameraYaw);
    const fwdZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);

    const moveX = fwdX * axes.z + rightX * axes.x;
    const moveZ = fwdZ * axes.z + rightZ * axes.x;

    // Sprint stamina
    const wantsSprint = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    this.sprinting = wantsSprint && hasInput && this.stamina > 0.05 && !this.gliding;
    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - dt * 0.24);
    } else if (this.gliding) {
      this.stamina = Math.max(0, this.stamina - dt * 0.1);
    } else {
      this.stamina = Math.min(1, this.stamina + dt * 0.34);
    }

    // Jump & glider activation
    if (input.consume('Space')) {
      this.jumpBuffer = 0.14;
      if (!this.grounded && this.y > getGroundHeight(this.x, this.z) + 1.4 && this.stamina > 0.08) {
        this.gliding = !this.gliding;
      }
    } else {
      this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    }

    if (this.grounded) {
      this.coyoteTimer = 0.14;
      this.gliding = false;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpBuffer > 0 && this.coyoteTimer > 0) {
      this.vy = 11.4;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBuffer = 0;
      particles.emitDustBurst(this.x, this.y, this.z, 3, 0.6, 0.9);
    }

    // Cancel glider if stamina depleted
    if (this.gliding && this.stamina <= 0.01) this.gliding = false;

    const maxSpeed = this.gliding ? 16.5 : this.sprinting ? 13.8 : 8.6;
    const accel = this.grounded ? 14.0 : this.gliding ? 4.2 : 5.5;
    const targetVX = hasInput ? moveX * maxSpeed : 0;
    const targetVZ = hasInput ? moveZ * maxSpeed : 0;

    this.vx = lerp(this.vx, targetVX, clamp(accel * dt, 0, 1));
    this.vz = lerp(this.vz, targetVZ, clamp(accel * dt, 0, 1));

    // Gravity & gentle gliding descent
    const grav = this.gliding && this.vy < 0 ? 4.2 : 27.0;
    this.vy -= grav * dt;
    if (this.gliding && this.vy < -3.2) {
      this.vy = lerp(this.vy, -3.2, clamp(dt * 8, 0, 1));
    }

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.y += this.vy * dt;

    // World boundary softly pushes back inside island waters
    const limit = WORLD_HALF_SIZE - 35;
    this.x = clamp(this.x, -limit, limit);
    this.z = clamp(this.z, -limit, limit);

    // Terrain & water collision
    const groundY = getGroundHeight(this.x, this.z);
    const minSurface = Math.max(groundY, SEA_LEVEL - 0.55);
    this.inWater = groundY < SEA_LEVEL - 0.25 && this.y <= SEA_LEVEL - 0.1;

    if (this.y <= minSurface) {
      if (!this.grounded && this.vy < -9.5) {
        particles.emitDustBurst(this.x, minSurface, this.z, 5, 0.9, 1.15);
      }
      this.y = minSurface;
      this.vy = 0;
      this.grounded = true;
      this.gliding = false;
    } else if (this.y > minSurface + 0.18) {
      this.grounded = false;
    }

    this.speed = Math.hypot(this.vx, this.vz);
    if (this.speed > 0.45) {
      const targetYaw = Math.atan2(this.vx, this.vz);
      this.yaw = lerpAngle(this.yaw, targetYaw, clamp(dt * 11, 0, 1));
    }

    this.walkPhase += this.speed * dt * 1.45;
    this.scarfWave += dt * (4.0 + this.speed * 0.55);

    if (this.sprinting && this.grounded && Math.random() < dt * 9) {
      particles.emitDustBurst(this.x, this.y, this.z, 1, 0.4, 0.85);
    }
  }
}
