// Lightweight GPU-ready particle system for dust plumes, boost flames, beacon sparks, and drifting pollen.

export class ParticleSystem {
  constructor(maxCount = 520) {
    this.maxCount = maxCount;
    this.particles = [];
    this.positions = new Float32Array(maxCount * 3);
    this.sizes = new Float32Array(maxCount);
    this.colors = new Float32Array(maxCount * 4);
    this.activeCount = 0;
  }

  emit({ x, y, z, vx = 0, vy = 0, vz = 0, size = 1.0, life = 1.0, r = 1, g = 1, b = 1, a = 0.8, drag = 0.96, grav = 0 }) {
    if (this.particles.length >= this.maxCount) {
      this.particles.shift();
    }
    this.particles.push({
      x, y, z, vx, vy, vz,
      size, life, maxLife: life,
      r, g, b, a, drag, grav,
    });
  }

  emitDustBurst(x, y, z, count = 4, spread = 1.6, scale = 1.8) {
    for (let i = 0; i < count; i++) {
      this.emit({
        x: x + (Math.random() - 0.5) * spread,
        y: y + 0.3 + Math.random() * 0.4,
        z: z + (Math.random() - 0.5) * spread,
        vx: (Math.random() - 0.5) * 2.4,
        vy: 1.0 + Math.random() * 2.2,
        vz: (Math.random() - 0.5) * 2.4,
        size: scale * (0.8 + Math.random() * 0.7),
        life: 0.75 + Math.random() * 0.65,
        r: 0.90, g: 0.80, b: 0.62, a: 0.56,
        drag: 0.93, grav: -0.4,
      });
    }
  }

  emitBoostFlame(x, y, z, dirX, dirZ) {
    for (let i = 0; i < 2; i++) {
      const hot = Math.random() > 0.35;
      this.emit({
        x: x + (Math.random() - 0.5) * 0.25,
        y: y + (Math.random() - 0.5) * 0.18,
        z: z + (Math.random() - 0.5) * 0.25,
        vx: -dirX * (8 + Math.random() * 5) + (Math.random() - 0.5) * 1.4,
        vy: (Math.random() - 0.3) * 1.4,
        vz: -dirZ * (8 + Math.random() * 5) + (Math.random() - 0.5) * 1.4,
        size: hot ? 1.35 : 2.1,
        life: 0.26 + Math.random() * 0.2,
        r: hot ? 0.38 : 1.0,
        g: hot ? 0.96 : 0.74,
        b: hot ? 1.0 : 0.24,
        a: 0.92,
        drag: 0.9,
      });
    }
  }

  emitBeaconBurst(x, y, z, color) {
    for (let i = 0; i < 64; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.5 + Math.random() * 11;
      this.emit({
        x, y: y + 1.5, z,
        vx: Math.cos(a) * sp,
        vy: 5.0 + Math.random() * 16.0,
        vz: Math.sin(a) * sp,
        size: 1.2 + Math.random() * 1.8,
        life: 1.4 + Math.random() * 1.6,
        r: color[0], g: color[1], b: color[2], a: 0.95,
        drag: 0.96, grav: 4.0,
      });
    }
  }

  emitAmbientPollen(cx, cy, cz, dt) {
    if (Math.random() < dt * 16) {
      this.emit({
        x: cx + (Math.random() - 0.5) * 58,
        y: cy + (Math.random() - 0.2) * 18,
        z: cz + (Math.random() - 0.5) * 58,
        vx: 0.9 + Math.random() * 0.9,
        vy: 0.2 + (Math.random() - 0.5) * 0.4,
        vz: 0.3 + (Math.random() - 0.5) * 0.8,
        size: 0.35 + Math.random() * 0.3,
        life: 3.2 + Math.random() * 2.5,
        r: 1.0, g: 0.95, b: 0.72, a: 0.6,
        drag: 1.0,
      });
    }
  }

  update(dt) {
    let write = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.grav * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vz *= Math.pow(p.drag, dt * 60);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const t = p.life / p.maxLife;
      const fade = t < 0.25 ? t / 0.25 : t > 0.8 ? (1 - t) / 0.2 : 1;

      this.positions[write * 3] = p.x;
      this.positions[write * 3 + 1] = p.y;
      this.positions[write * 3 + 2] = p.z;
      this.sizes[write] = p.size * (0.65 + (1 - t) * 0.9);
      this.colors[write * 4] = p.r;
      this.colors[write * 4 + 1] = p.g;
      this.colors[write * 4 + 2] = p.b;
      this.colors[write * 4 + 3] = p.a * fade;

      this.particles[write] = p;
      write++;
    }
    this.particles.length = write;
    this.activeCount = write;
  }
}
