// Procedural 3D mesh builders (zero dependencies).
// All meshes return interleaved arrays { positions, normals, colors, indices } or GPU-ready Float32Arrays.

import { clamp, lerp, v3Cross, v3Normalize, v3Sub } from './math.js';
import {
  GRID_RES,
  SEA_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_SIZE,
  getBiomeWeights,
  getTerrainHeight,
  heightGrid,
  normalGrid,
  roadMaskGrid,
} from './worldData.js';

export class MeshAccumulator {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.colors = [];
  }

  addTri(a, b, c, color, smoothNormals = null) {
    let na, nb, nc;
    if (smoothNormals) {
      [na, nb, nc] = smoothNormals;
    } else {
      const n = v3Normalize(v3Cross(v3Sub(b, a), v3Sub(c, a)));
      na = nb = nc = n;
    }
    this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.normals.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
    this.colors.push(
      color[0], color[1], color[2],
      color[0], color[1], color[2],
      color[0], color[1], color[2]
    );
  }

  addQuad(a, b, c, d, color) {
    this.addTri(a, b, c, color);
    this.addTri(a, c, d, color);
  }

  addBox(cx, cy, cz, sx, sy, sz, color, rotY = 0, rotX = 0, rotZ = 0) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const cyr = Math.cos(rotY), syr = Math.sin(rotY);
    const cxr = Math.cos(rotX), sxr = Math.sin(rotX);
    const czr = Math.cos(rotZ), szr = Math.sin(rotZ);

    const xf = (x, y, z) => {
      // Z
      let x1 = x * czr - y * szr;
      let y1 = x * szr + y * czr;
      let z1 = z;
      // X
      let y2 = y1 * cxr - z1 * sxr;
      let z2 = y1 * sxr + z1 * cxr;
      let x2 = x1;
      // Y
      return [
        cx + x2 * cyr + z2 * syr,
        cy + y2,
        cz - x2 * syr + z2 * cyr,
      ];
    };

    const p000 = xf(-hx, -hy, -hz);
    const p100 = xf( hx, -hy, -hz);
    const p110 = xf( hx,  hy, -hz);
    const p010 = xf(-hx,  hy, -hz);
    const p001 = xf(-hx, -hy,  hz);
    const p101 = xf( hx, -hy,  hz);
    const p111 = xf( hx,  hy,  hz);
    const p011 = xf(-hx,  hy,  hz);

    this.addQuad(p001, p101, p111, p011, color); // +Z
    this.addQuad(p100, p000, p010, p110, color); // -Z
    this.addQuad(p101, p100, p110, p111, color); // +X
    this.addQuad(p000, p001, p011, p010, color); // -X
    this.addQuad(p011, p111, p110, p010, color); // +Y
    this.addQuad(p000, p100, p101, p001, color); // -Y
  }

  addCylinder(cx, yBottom, cz, rBottom, rTop, height, segs, color, colorTop = null, rotY = 0, closedCaps = true) {
    const cTop = colorTop ?? color;
    const yTop = yBottom + height;
    for (let i = 0; i < segs; i++) {
      const a0 = rotY + (i / segs) * Math.PI * 2;
      const a1 = rotY + ((i + 1) / segs) * Math.PI * 2;
      const b0 = [cx + Math.cos(a0) * rBottom, yBottom, cz + Math.sin(a0) * rBottom];
      const b1 = [cx + Math.cos(a1) * rBottom, yBottom, cz + Math.sin(a1) * rBottom];
      const t0 = [cx + Math.cos(a0) * rTop, yTop, cz + Math.sin(a0) * rTop];
      const t1 = [cx + Math.cos(a1) * rTop, yTop, cz + Math.sin(a1) * rTop];
      const n0 = v3Normalize([Math.cos(a0), (rBottom - rTop) / (height || 1), Math.sin(a0)]);
      const n1 = v3Normalize([Math.cos(a1), (rBottom - rTop) / (height || 1), Math.sin(a1)]);
      this.addTri(b0, b1, t1, color, [n0, n1, n1]);
      this.addTri(b0, t1, t0, color, [n0, n1, n0]);
      if (closedCaps) {
        if (rTop > 0.001) this.addTri([cx, yTop, cz], t0, t1, cTop, [[0, 1, 0], [0, 1, 0], [0, 1, 0]]);
        if (rBottom > 0.001) this.addTri([cx, yBottom, cz], b1, b0, color, [[0, -1, 0], [0, -1, 0], [0, -1, 0]]);
      }
    }
  }

  addCone(cx, yBottom, cz, radius, height, segs, color, rotY = 0) {
    this.addCylinder(cx, yBottom, cz, radius, 0, height, segs, color, color, rotY, true);
  }

  addSphere(cx, cy, cz, rx, ry, rz, latSegs, lonSegs, color, flat = false) {
    for (let lat = 0; lat < latSegs; lat++) {
      const t0 = (lat / latSegs) * Math.PI;
      const t1 = ((lat + 1) / latSegs) * Math.PI;
      for (let lon = 0; lon < lonSegs; lon++) {
        const p0 = (lon / lonSegs) * Math.PI * 2;
        const p1 = ((lon + 1) / lonSegs) * Math.PI * 2;
        const pt = (t, p) => {
          const sx = Math.sin(t) * Math.cos(p);
          const sy = Math.cos(t);
          const sz = Math.sin(t) * Math.sin(p);
          return {
            p: [cx + sx * rx, cy + sy * ry, cz + sz * rz],
            n: v3Normalize([sx / rx, sy / ry, sz / rz]),
          };
        };
        const a = pt(t0, p0);
        const b = pt(t0, p1);
        const c = pt(t1, p1);
        const d = pt(t1, p0);
        if (flat) {
          this.addTri(a.p, c.p, b.p, color);
          this.addTri(a.p, d.p, c.p, color);
        } else {
          this.addTri(a.p, c.p, b.p, color, [a.n, c.n, b.n]);
          this.addTri(a.p, d.p, c.p, color, [a.n, d.n, c.n]);
        }
      }
    }
  }

  addTorus(cx, cy, cz, majorR, minorR, majorSegs, minorSegs, color, tiltX = 0, tiltZ = 0) {
    const cxr = Math.cos(tiltX), sxr = Math.sin(tiltX);
    const czr = Math.cos(tiltZ), szr = Math.sin(tiltZ);
    const xf = (x, y, z) => {
      const x1 = x * czr - y * szr;
      const y1 = x * szr + y * czr;
      const y2 = y1 * cxr - z * sxr;
      const z2 = y1 * sxr + z * cxr;
      return [cx + x1, cy + y2, cz + z2];
    };
    for (let i = 0; i < majorSegs; i++) {
      const u0 = (i / majorSegs) * Math.PI * 2;
      const u1 = ((i + 1) / majorSegs) * Math.PI * 2;
      for (let j = 0; j < minorSegs; j++) {
        const v0 = (j / minorSegs) * Math.PI * 2;
        const v1 = ((j + 1) / minorSegs) * Math.PI * 2;
        const pt = (u, v) => {
          const r = majorR + minorR * Math.cos(v);
          return xf(r * Math.cos(u), minorR * Math.sin(v), r * Math.sin(u));
        };
        const a = pt(u0, v0);
        const b = pt(u1, v0);
        const c = pt(u1, v1);
        const d = pt(u0, v1);
        this.addQuad(a, b, c, d, color);
      }
    }
  }

  // Add a wheel centered at (0,0,0) with axle along X axis
  addWheel(cx, cy, cz, radius, width, segs, tireCol, hubCol) {
    const hw = width * 0.5;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const l0 = [cx - hw, cy + s0 * radius, cz + c0 * radius];
      const l1 = [cx - hw, cy + s1 * radius, cz + c1 * radius];
      const r0 = [cx + hw, cy + s0 * radius, cz + c0 * radius];
      const r1 = [cx + hw, cy + s1 * radius, cz + c1 * radius];
      const n0 = [0, s0, c0];
      const n1 = [0, s1, c1];
      this.addTri(l0, r0, r1, tireCol, [n0, n0, n1]);
      this.addTri(l0, r1, l1, tireCol, [n0, n1, n1]);
      // Side caps
      this.addTri([cx - hw, cy, cz], l1, l0, hubCol, [[-1, 0, 0], [-1, 0, 0], [-1, 0, 0]]);
      this.addTri([cx + hw, cy, cz], r0, r1, hubCol, [[1, 0, 0], [1, 0, 0], [1, 0, 0]]);
    }
  }

  toBuffers() {
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      colors: new Float32Array(this.colors),
      count: this.positions.length / 3,
    };
  }
}

// Build indexed terrain mesh directly from cached heightfield
export function buildTerrainMesh() {
  const vertCount = GRID_RES * GRID_RES;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const biomes = new Float32Array(vertCount * 4);
  const indices = new Uint32Array((GRID_RES - 1) * (GRID_RES - 1) * 6);

  for (let gz = 0; gz < GRID_RES; gz++) {
    const z = -WORLD_HALF_SIZE + (gz / (GRID_RES - 1)) * WORLD_SIZE;
    for (let gx = 0; gx < GRID_RES; gx++) {
      const x = -WORLD_HALF_SIZE + (gx / (GRID_RES - 1)) * WORLD_SIZE;
      const idx = gz * GRID_RES + gx;
      const p = idx * 3;
      const b = idx * 4;
      positions[p] = x;
      positions[p + 1] = heightGrid[idx];
      positions[p + 2] = z;
      normals[p] = normalGrid[p];
      normals[p + 1] = normalGrid[p + 1];
      normals[p + 2] = normalGrid[p + 2];
      const bw = getBiomeWeights(x, z);
      biomes[b] = roadMaskGrid[idx];
      biomes[b + 1] = bw.canyon;
      biomes[b + 2] = bw.meadow;
      biomes[b + 3] = bw.highland;
    }
  }

  let k = 0;
  for (let gz = 0; gz < GRID_RES - 1; gz++) {
    for (let gx = 0; gx < GRID_RES - 1; gx++) {
      const a = gz * GRID_RES + gx;
      const b = a + 1;
      const c = a + GRID_RES;
      const d = c + 1;
      indices[k++] = a;
      indices[k++] = c;
      indices[k++] = b;
      indices[k++] = b;
      indices[k++] = c;
      indices[k++] = d;
    }
  }
  return { positions, normals, biomes, indices };
}

// Build wide coastal ocean plane with depth-to-terrain attribute for shallow water absorption & foam
export function buildWaterMesh() {
  const res = 110;
  const extent = 640;
  const positions = new Float32Array(res * res * 3);
  const depths = new Float32Array(res * res);
  const indices = new Uint32Array((res - 1) * (res - 1) * 6);

  for (let gz = 0; gz < res; gz++) {
    const z = -extent + (gz / (res - 1)) * extent * 2;
    for (let gx = 0; gx < res; gx++) {
      const x = -extent + (gx / (res - 1)) * extent * 2;
      const idx = gz * res + gx;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = SEA_LEVEL;
      positions[idx * 3 + 2] = z;
      const th = Math.abs(x) <= WORLD_HALF_SIZE && Math.abs(z) <= WORLD_HALF_SIZE ? getTerrainHeight(x, z) : -18;
      depths[idx] = Math.max(0, SEA_LEVEL - th);
    }
  }

  let k = 0;
  for (let gz = 0; gz < res - 1; gz++) {
    for (let gx = 0; gx < res - 1; gx++) {
      const a = gz * res + gx;
      const b = a + 1;
      const c = a + res;
      const d = c + 1;
      indices[k++] = a;
      indices[k++] = c;
      indices[k++] = b;
      indices[k++] = b;
      indices[k++] = c;
      indices[k++] = d;
    }
  }
  return { positions, depths, indices };
}

// Sky dome cube (rendered at infinite depth)
export function buildSkyCube() {
  const s = 1;
  const v = [
    -s, -s, -s,  s, -s, -s,  s,  s, -s, -s, -s, -s,  s,  s, -s, -s,  s, -s,
     s, -s,  s, -s, -s,  s, -s,  s,  s,  s, -s,  s, -s,  s,  s,  s,  s,  s,
    -s, -s,  s, -s, -s, -s, -s,  s, -s, -s, -s,  s, -s,  s, -s, -s,  s,  s,
     s, -s, -s,  s, -s,  s,  s,  s,  s,  s, -s, -s,  s,  s,  s,  s,  s, -s,
    -s,  s, -s,  s,  s, -s,  s,  s,  s, -s,  s, -s,  s,  s,  s, -s,  s,  s,
    -s, -s,  s,  s, -s,  s,  s, -s, -s, -s, -s,  s,  s, -s, -s, -s, -s, -s,
  ];
  return new Float32Array(v);
}

// Open-ended vertical cylinder for glowing beacon sky-pillars
export function buildBeamCylinder() {
  const segs = 16;
  const positions = [];
  const normals = [];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const x0 = Math.cos(a0), z0 = Math.sin(a0);
    const x1 = Math.cos(a1), z1 = Math.sin(a1);
    positions.push(x0, 0, z0, x1, 0, z1, x1, 1, z1);
    normals.push(x0, 0, z0, x1, 0, z1, x1, 0, z1);
    positions.push(x0, 0, z0, x1, 1, z1, x0, 1, z0);
    normals.push(x0, 0, z0, x1, 0, z1, x0, 0, z0);
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    count: positions.length / 3,
  };
}

// ---- Stylized Character Parts ----
export function buildCharacterMeshes() {
  const poncho = [0.16, 0.56, 0.62]; // teal traveler cloak
  const tunic = [0.92, 0.87, 0.76];
  const scarf = [0.88, 0.30, 0.24];  // iconic crimson scarf
  const skin = [0.92, 0.76, 0.62];
  const hat = [0.86, 0.68, 0.36];    // warm straw/leather sun hat
  const leather = [0.40, 0.25, 0.16];
  const brass = [0.92, 0.75, 0.30];
  const boot = [0.28, 0.20, 0.15];

  // Torso + cloak + backpack + hat + head
  const body = new MeshAccumulator();
  body.addBox(0, 1.08, 0, 0.54, 0.62, 0.34, tunic);
  body.addCylinder(0, 0.78, 0, 0.44, 0.27, 0.58, 8, poncho); // flowing poncho skirt
  body.addBox(0, 1.38, 0, 0.52, 0.16, 0.38, scarf); // neck wrap
  body.addBox(0, 1.12, -0.26, 0.40, 0.44, 0.22, leather); // satchel backpack
  body.addCylinder(0, 1.34, -0.28, 0.08, 0.08, 0.28, 6, [0.95, 0.90, 0.78]); // rolled map tube
  body.addBox(0.22, 1.02, -0.32, 0.10, 0.14, 0.10, brass); // mini lantern
  // Head
  body.addSphere(0, 1.66, 0, 0.22, 0.24, 0.22, 6, 8, skin, false);
  // Explorer wide-brimmed hat
  body.addCylinder(0, 1.82, 0, 0.48, 0.44, 0.05, 12, hat);
  body.addCylinder(0, 1.86, 0, 0.24, 0.18, 0.20, 10, hat);
  body.addCylinder(0, 1.86, 0, 0.25, 0.24, 0.06, 10, scarf);

  // Flowing scarf tail (animated separately!)
  const scarfTail = new MeshAccumulator();
  scarfTail.addBox(0, -0.06, -0.28, 0.16, 0.05, 0.58, scarf);
  scarfTail.addBox(0, -0.10, -0.72, 0.14, 0.04, 0.38, scarf);

  // Single limb (arm/leg)
  const leg = new MeshAccumulator();
  leg.addBox(0, -0.32, 0, 0.18, 0.46, 0.18, [0.24, 0.28, 0.34]);
  leg.addBox(0, -0.60, 0.04, 0.20, 0.16, 0.28, boot);

  const arm = new MeshAccumulator();
  arm.addBox(0, -0.24, 0, 0.15, 0.44, 0.15, poncho);
  arm.addSphere(0, -0.46, 0, 0.08, 0.08, 0.08, 4, 6, skin);

  // Golden canvas Sky-Glider canopy
  const glider = new MeshAccumulator();
  const sailCol = [0.96, 0.80, 0.36];
  const trimCol = [0.84, 0.34, 0.24];
  const frameCol = [0.36, 0.24, 0.16];
  // Left wing
  glider.addQuad([-0.08, 0.28, 0.55], [-2.15, 0.05, -0.45], [-2.05, -0.02, -0.95], [-0.08, 0.12, -0.55], sailCol);
  glider.addQuad([-0.08, 0.28, 0.55], [-2.15, 0.05, -0.45], [-2.15, 0.08, -0.36], [-0.08, 0.30, 0.62], trimCol);
  // Right wing
  glider.addQuad([0.08, 0.28, 0.55], [0.08, 0.12, -0.55], [2.05, -0.02, -0.95], [2.15, 0.05, -0.45], sailCol);
  glider.addQuad([0.08, 0.28, 0.55], [0.08, 0.30, 0.62], [2.15, 0.08, -0.36], [2.15, 0.05, -0.45], trimCol);
  // Center crossbar & mast
  glider.addBox(0, 0.22, 0.05, 4.15, 0.06, 0.06, frameCol);
  glider.addBox(0, 0.18, 0.0, 0.07, 0.07, 1.35, frameCol);

  return {
    body: body.toBuffers(),
    scarfTail: scarfTail.toBuffers(),
    leg: leg.toBuffers(),
    arm: arm.toBuffers(),
    glider: glider.toBuffers(),
  };
}

// ---- Wind-Skiff Dune Rover ----
export function buildRoverMeshes() {
  const hull = [0.93, 0.58, 0.20];     // warm ochre-gold paint
  const accent = [0.16, 0.52, 0.58];   // deep sea teal stripe
  const darkMetal = [0.20, 0.23, 0.27];
  const brass = [0.88, 0.72, 0.30];
  const glass = [0.68, 0.90, 0.95];
  const sail = [0.96, 0.92, 0.82];
  const core = [0.30, 0.94, 0.98];

  const chassis = new MeshAccumulator();
  // Main lower tub
  chassis.addBox(0, 0.68, 0, 1.85, 0.42, 3.65, darkMetal);
  // Sculpted upper hood & side pods
  chassis.addBox(0, 0.98, 1.15, 1.56, 0.40, 1.42, hull);
  chassis.addBox(0, 1.12, 1.72, 1.42, 0.18, 0.42, accent);
  chassis.addBox(0, 0.98, -1.08, 1.74, 0.48, 1.36, hull);
  chassis.addBox(-0.88, 0.92, 0.0, 0.26, 0.36, 1.56, accent);
  chassis.addBox( 0.88, 0.92, 0.0, 0.26, 0.36, 1.56, accent);
  // Front bash bumper
  chassis.addBox(0, 0.74, 2.02, 1.72, 0.16, 0.22, brass);
  chassis.addBox(-0.56, 0.92, 1.98, 0.12, 0.28, 0.12, brass);
  chassis.addBox( 0.56, 0.92, 1.98, 0.12, 0.28, 0.12, brass);
  // Twin warm headlights
  chassis.addCylinder(-0.58, 1.00, 1.92, 0.16, 0.16, 0.12, 8, [1.0, 0.96, 0.72]);
  chassis.addCylinder( 0.58, 1.00, 1.92, 0.16, 0.16, 0.12, 8, [1.0, 0.96, 0.72]);
  // Angled cockpit windshield
  chassis.addBox(0, 1.34, 0.62, 1.32, 0.44, 0.08, glass, 0, -0.45);
  // Open roll-cage struts
  chassis.addBox(-0.70, 1.54, -0.58, 0.09, 0.92, 0.09, darkMetal);
  chassis.addBox( 0.70, 1.54, -0.58, 0.09, 0.92, 0.09, darkMetal);
  chassis.addBox(-0.70, 1.66, 0.02, 0.09, 0.09, 1.24, darkMetal);
  chassis.addBox( 0.70, 1.66, 0.02, 0.09, 0.09, 1.24, darkMetal);
  chassis.addBox(0, 1.98, -0.58, 1.48, 0.09, 0.09, darkMetal);
  // Solar capacitor core on rear deck
  chassis.addCylinder(0, 1.22, -1.12, 0.36, 0.30, 0.44, 8, core);
  chassis.addTorus(0, 1.44, -1.12, 0.38, 0.06, 12, 6, brass);
  // Twin exhaust thrusters
  chassis.addCylinder(-0.50, 0.76, -1.96, 0.22, 0.18, 0.38, 8, darkMetal);
  chassis.addCylinder( 0.50, 0.76, -1.96, 0.22, 0.18, 0.38, 8, darkMetal);
  // Iconic dorsal wind-sail fin
  chassis.addBox(0, 2.02, -1.05, 0.08, 1.55, 0.08, brass);
  chassis.addQuad([0, 2.75, -1.05], [0, 1.45, -1.05], [0, 1.75, -1.95], [0, 2.55, -1.58], sail);
  chassis.addQuad([0, 2.75, -1.05], [0, 2.55, -1.58], [0, 1.75, -1.95], [0, 1.45, -1.05], sail);

  const wheel = new MeshAccumulator();
  wheel.addWheel(0, 0, 0, 0.62, 0.46, 12, [0.16, 0.17, 0.19], brass);

  return { chassis: chassis.toBuffers(), wheel: wheel.toBuffers() };
}

// ---- Landmarks & World Architecture ----
export function buildCottageMesh(wallCol, roofCol) {
  const m = new MeshAccumulator();
  const trim = [0.42, 0.28, 0.18];
  const stone = [0.58, 0.56, 0.52];
  const win = [1.0, 0.84, 0.48];
  // Stone plinth
  m.addBox(0, 0.35, 0, 5.4, 0.9, 4.4, stone);
  // Main plaster wall
  m.addBox(0, 2.25, 0, 4.9, 3.0, 3.9, wallCol);
  // Pitched terracotta/slate roof
  const r = 3.2;
  const h = 2.45;
  const y0 = 3.65;
  const y1 = y0 + h;
  const l = 2.95;
  m.addQuad([-r, y0, l], [r, y0, l], [0, y1, l], [0, y1, l], wallCol);
  m.addQuad([r, y0, -l * 0.72], [-r, y0, -l * 0.72], [0, y1, -l * 0.72], [0, y1, -l * 0.72], wallCol);
  m.addQuad([-r, y0, l], [0, y1, l], [0, y1, -l], [-r, y0, -l], roofCol);
  m.addQuad([r, y0, -l], [0, y1, -l], [0, y1, l], [r, y0, l], roofCol);
  // Chimney
  m.addBox(1.4, 5.1, -0.8, 0.72, 2.1, 0.72, stone);
  // Door & glowing windows
  m.addBox(0, 1.5, 1.98, 1.05, 1.75, 0.14, trim);
  m.addBox(-1.45, 2.35, 1.98, 0.78, 0.78, 0.12, win);
  m.addBox( 1.45, 2.35, 1.98, 0.78, 0.78, 0.12, win);
  m.addBox(2.48, 2.35, 0, 0.12, 0.78, 0.85, win);
  m.addBox(-2.48, 2.35, 0, 0.12, 0.78, 0.85, win);
  // Wooden front awning
  m.addBox(0, 2.55, 2.45, 1.9, 0.14, 1.0, roofCol, 0, 0.25);
  return m.toBuffers();
}

export function buildBelltowerMesh() {
  const m = new MeshAccumulator();
  const stone = [0.76, 0.72, 0.65];
  const darkStone = [0.56, 0.53, 0.48];
  const roof = [0.78, 0.34, 0.23];
  const brass = [0.92, 0.72, 0.28];
  // Base terrace
  m.addCylinder(0, -1.0, 0, 6.2, 5.8, 2.2, 8, darkStone);
  // Lower tower shaft
  m.addBox(0, 4.8, 0, 4.4, 7.6, 4.4, stone);
  // Upper belfry pillars
  for (const sx of [-1.6, 1.6]) {
    for (const sz of [-1.6, 1.6]) {
      m.addBox(sx, 10.6, sz, 0.75, 4.2, 0.75, stone);
    }
  }
  // Hanging brass bell
  m.addCylinder(0, 9.6, 0, 0.95, 0.45, 1.45, 10, brass);
  // Belfry cornice & pyramid roof
  m.addBox(0, 12.8, 0, 5.0, 0.5, 5.0, darkStone);
  m.addCone(0, 13.0, 0, 3.8, 4.4, 4, roof, Math.PI * 0.25);
  // Finial spire
  m.addCylinder(0, 17.0, 0, 0.15, 0.08, 2.0, 6, brass);
  return m.toBuffers();
}

export function buildLighthouseMesh() {
  const m = new MeshAccumulator();
  const rock = [0.52, 0.52, 0.50];
  const cream = [0.95, 0.92, 0.84];
  const red = [0.80, 0.24, 0.20];
  const dark = [0.18, 0.22, 0.26];
  const glass = [1.0, 0.94, 0.62];

  // Octagonal stone plinth
  m.addCylinder(0, -2.5, 0, 7.6, 6.8, 4.2, 10, rock);
  // Red & cream striped tower tiers
  m.addCylinder(0, 1.6, 0, 4.2, 3.8, 5.0, 14, cream);
  m.addCylinder(0, 6.6, 0, 3.8, 3.35, 5.0, 14, red);
  m.addCylinder(0, 11.6, 0, 3.35, 2.95, 5.0, 14, cream);
  m.addCylinder(0, 16.6, 0, 2.95, 2.6, 4.2, 14, red);
  // Gallery deck & railing
  m.addCylinder(0, 20.8, 0, 3.8, 3.8, 0.6, 14, dark);
  m.addTorus(0, 22.1, 0, 3.65, 0.12, 16, 6, dark);
  // Glowing lantern room
  m.addCylinder(0, 21.4, 0, 2.1, 2.1, 3.4, 12, glass);
  // Red dome cap & weathervane
  m.addCone(0, 24.8, 0, 2.65, 3.2, 12, red);
  m.addCylinder(0, 27.6, 0, 0.12, 0.06, 2.2, 6, dark);
  return m.toBuffers();
}

export function buildWindmillTowerMesh() {
  const m = new MeshAccumulator();
  const stone = [0.78, 0.72, 0.62];
  const darkStone = [0.54, 0.50, 0.44];
  const timber = [0.44, 0.28, 0.16];
  const roof = [0.72, 0.34, 0.22];
  // Stone terrace
  m.addCylinder(0, -1.5, 0, 6.4, 5.8, 2.6, 10, darkStone);
  // Tapered cylindrical body
  m.addCylinder(0, 1.0, 0, 4.4, 3.0, 13.0, 12, stone);
  // Timber belt & wooden cap
  m.addTorus(0, 6.2, 0, 3.85, 0.22, 12, 6, timber);
  m.addCone(0, 14.0, 0, 3.45, 3.8, 12, roof);
  // Door & windows
  m.addBox(0, 2.4, 4.2, 1.4, 2.4, 0.4, timber);
  m.addBox(0, 8.8, 3.35, 0.9, 1.1, 0.3, [1.0, 0.85, 0.45]);
  return m.toBuffers();
}

export function buildWindmillSailsMesh() {
  const m = new MeshAccumulator();
  const timber = [0.42, 0.27, 0.15];
  const sail = [0.96, 0.90, 0.74];
  m.addCylinder(0, 0, 0, 0.45, 0.45, 1.6, 8, timber);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    // Main spar
    const len = 8.4;
    m.addBox(ca * len * 0.5, sa * len * 0.5, 0, len, 0.28, 0.22, timber, 0, 0, a);
    // Sail cloth offset slightly to one side of spar
    const perpX = -sa * 1.05;
    const perpY = ca * 1.05;
    const sx = ca * len * 0.58 + perpX;
    const sy = sa * len * 0.58 + perpY;
    m.addBox(sx, sy, 0.08, len * 0.72, 1.85, 0.06, sail, 0.14, 0.0, a);
  }
  return m.toBuffers();
}

export function buildAqueductMesh() {
  const m = new MeshAccumulator();
  const sandstone = [0.82, 0.62, 0.44];
  const shade = [0.68, 0.48, 0.32];
  const cap = [0.88, 0.72, 0.52];
  // 5 dramatic Roman/stylized desert arches spanning 68m!
  const count = 5;
  const span = 13.5;
  const startX = -((count - 1) * span) * 0.5;
  for (let i = 0; i <= count; i++) {
    const px = startX + (i - 0.5) * span;
    const pillarH = 26;
    m.addBox(px, pillarH * 0.5 - 6, 0, 3.8, pillarH, 5.4, sandstone);
    m.addBox(px, -3, 0, 4.6, 5.5, 6.2, shade);
    m.addBox(px, 14, 0, 4.4, 0.8, 6.0, cap);
  }
  // Upper water channel deck (partially broken ruin vibe on far end)
  m.addBox(0, 19.6, 0, count * span + 4, 2.6, 5.8, cap);
  m.addBox(0, 21.4, -2.4, count * span + 4, 1.4, 0.9, shade);
  m.addBox(0, 21.4,  2.4, count * span + 4, 1.4, 0.9, shade);
  // Arch spandrel segments
  for (let i = 0; i < count; i++) {
    const cx = startX + i * span;
    for (let s = 0; s < 5; s++) {
      const t0 = ((s / 5) - 0.5) * Math.PI;
      const ax = cx + Math.sin(t0) * 4.8;
      const ay = 13.5 + Math.cos(t0) * 4.8;
      m.addBox(ax, ay + 1.0, 0, 2.6, 2.6, 5.0, sandstone, 0, 0, -t0 * 0.5);
    }
  }
  return m.toBuffers();
}

export function buildShrineMesh() {
  const m = new MeshAccumulator();
  const stone = [0.80, 0.62, 0.44];
  const dark = [0.56, 0.40, 0.28];
  const gold = [0.95, 0.78, 0.30];
  m.addCylinder(0, -1.5, 0, 8.2, 7.6, 2.6, 12, dark);
  m.addCylinder(0, 1.1, 0, 5.6, 5.4, 0.8, 12, stone);
  // Ring of 6 tall carved sandstone monoliths
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * 5.8;
    const z = Math.sin(a) * 5.8;
    const h = i % 2 === 0 ? 9.5 : 7.2;
    m.addBox(x, h * 0.5 + 0.8, z, 1.3, h, 1.1, stone, -a);
    m.addBox(x, h + 1.0, z, 1.45, 0.35, 1.25, gold, -a);
  }
  // Central pedestal
  m.addCylinder(0, 1.9, 0, 1.5, 1.1, 2.6, 8, dark);
  return m.toBuffers();
}

export function buildObservatoryMesh() {
  const m = new MeshAccumulator();
  const limestone = [0.90, 0.88, 0.82];
  const slate = [0.46, 0.50, 0.54];
  const copper = [0.22, 0.60, 0.62]; // aged turquoise copper dome
  const brass = [0.92, 0.74, 0.28];

  // Grand stepped stone plaza
  m.addCylinder(0, -2.5, 0, 14.5, 13.5, 4.0, 16, slate);
  m.addCylinder(0, 1.5, 0, 10.5, 10.2, 1.4, 16, limestone);
  // Main drum hall
  m.addCylinder(0, 2.9, 0, 7.6, 7.2, 8.8, 16, limestone);
  m.addTorus(0, 11.7, 0, 7.35, 0.42, 16, 6, brass);
  // Copper observatory dome
  m.addSphere(0, 11.8, 0, 7.1, 6.4, 7.1, 8, 16, copper, false);
  // Telescope slit arch housing
  m.addBox(0, 15.2, 3.6, 2.4, 3.6, 5.2, brass, 0, -0.45);
  m.addCylinder(0, 16.0, 5.4, 0.9, 0.9, 4.2, 10, slate);
  // Grand entry portico
  m.addBox(0, 4.8, 8.2, 5.2, 4.8, 3.4, limestone);
  m.addCone(0, 7.2, 8.2, 3.8, 2.2, 4, copper, Math.PI * 0.25);
  return m.toBuffers();
}

export function buildAstrolabeRingMesh(radius, thickness) {
  const m = new MeshAccumulator();
  m.addTorus(0, 0, 0, radius, thickness, 24, 6, [0.96, 0.80, 0.34]);
  return m.toBuffers();
}

export function buildBridgeMesh() {
  const m = new MeshAccumulator();
  const stone = [0.68, 0.64, 0.56];
  const deck = [0.58, 0.42, 0.26];
  const rail = [0.46, 0.32, 0.20];
  const len = 54;
  const segs = 18;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const tm = (t0 + t1) * 0.5;
    const x = -len * 0.5 + tm * len;
    const y = 5.4 + Math.sin(tm * Math.PI) * 3.4;
    const slope = Math.cos(tm * Math.PI) * 3.4 * Math.PI / len;
    const wSeg = len / segs + 0.15;
    m.addBox(x, y - 0.35, 0, wSeg, 0.72, 10.6, deck, 0, 0, Math.atan(slope));
    // Parapet rails
    m.addBox(x, y + 0.85, -4.9, wSeg, 1.1, 0.55, rail, 0, 0, Math.atan(slope));
    m.addBox(x, y + 0.85,  4.9, wSeg, 1.1, 0.55, rail, 0, 0, Math.atan(slope));
    // Stone piers descending into the sea
    if (i % 5 === 2) {
      m.addBox(x, y * 0.5 - 5.0, -4.0, 2.4, y + 10.0, 2.4, stone);
      m.addBox(x, y * 0.5 - 5.0,  4.0, 2.4, y + 10.0, 2.4, stone);
    }
  }
  return m.toBuffers();
}

export function buildPierMesh() {
  const m = new MeshAccumulator();
  const wood = [0.52, 0.36, 0.22];
  const post = [0.36, 0.24, 0.15];
  m.addBox(0, 2.1, 0, 9.0, 0.45, 36.0, wood);
  for (let z = -16; z <= 16; z += 6) {
    m.addCylinder(-4.0, -4.0, z, 0.36, 0.34, 7.6, 8, post);
    m.addCylinder( 4.0, -4.0, z, 0.36, 0.34, 7.6, 8, post);
  }
  return m.toBuffers();
}

export function buildBoatMesh() {
  const m = new MeshAccumulator();
  const hull = [0.54, 0.32, 0.18];
  const trim = [0.92, 0.88, 0.78];
  const sail = [0.96, 0.94, 0.88];
  m.addBox(0, 0.35, 0, 2.4, 0.85, 6.2, hull);
  m.addCone(0, 0.35, 3.8, 1.25, 2.0, 4, hull, Math.PI * 0.25);
  m.addBox(0, 0.82, 0, 2.52, 0.16, 6.0, trim);
  m.addCylinder(0, 0.8, 0.2, 0.14, 0.10, 6.8, 6, hull);
  // Billowing sail
  m.addQuad([0, 7.1, 0.2], [0, 1.9, 0.2], [1.4, 3.0, -1.6], [0.4, 6.2, -1.0], sail);
  m.addQuad([0, 7.1, 0.2], [0.4, 6.2, -1.0], [1.4, 3.0, -1.6], [0, 1.9, 0.2], sail);
  return m.toBuffers();
}

export function buildRockArchMesh() {
  const m = new MeshAccumulator();
  const rock = [0.76, 0.44, 0.26];
  const segs = 12;
  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * Math.PI;
    const x = Math.cos(t) * 14.5;
    const y = Math.sin(t) * 15.0;
    const thick = lerp(5.2, 3.0, Math.sin(t));
    m.addBox(x, y, 0, thick, thick * 1.15, 5.4, rock, 0, 0, t - Math.PI * 0.5);
  }
  return m.toBuffers();
}

export function buildPineMesh(tint = 0) {
  const m = new MeshAccumulator();
  const trunk = [0.40, 0.26, 0.16];
  const leaf = [
    lerp(0.16, 0.24, tint),
    lerp(0.42, 0.52, tint),
    lerp(0.26, 0.30, tint),
  ];
  m.addCylinder(0, 0, 0, 0.38, 0.26, 2.2, 6, trunk);
  m.addCone(0, 1.6, 0, 2.5, 3.8, 7, leaf);
  m.addCone(0, 3.6, 0, 2.0, 3.4, 7, leaf, 0.45);
  m.addCone(0, 5.4, 0, 1.4, 2.8, 7, leaf, 0.9);
  return m.toBuffers();
}

export function buildOakMesh(tint = 0) {
  const m = new MeshAccumulator();
  const trunk = [0.46, 0.30, 0.18];
  const leafA = [lerp(0.28, 0.58, tint), lerp(0.56, 0.62, tint), lerp(0.22, 0.24, tint)];
  const leafB = [leafA[0] * 1.08, leafA[1] * 1.06, leafA[2] * 0.96];
  m.addCylinder(0, 0, 0, 0.46, 0.28, 3.2, 6, trunk);
  m.addSphere(0, 4.4, 0, 2.4, 2.0, 2.4, 5, 7, leafA, true);
  m.addSphere(1.2, 3.8, 0.9, 1.5, 1.3, 1.5, 4, 6, leafB, true);
  m.addSphere(-1.1, 3.9, -0.7, 1.4, 1.25, 1.4, 4, 6, leafB, true);
  return m.toBuffers();
}

export function buildRockMesh(canyon = false) {
  const m = new MeshAccumulator();
  const col = canyon ? [0.74, 0.45, 0.28] : [0.54, 0.53, 0.50];
  m.addSphere(0, 0.7, 0, 1.4, 1.0, 1.25, 4, 6, col, true);
  return m.toBuffers();
}

export function buildTuftMesh() {
  const m = new MeshAccumulator();
  const c1 = [0.44, 0.66, 0.28];
  const c2 = [0.58, 0.74, 0.30];
  m.addTri([-0.4, 0, 0], [0.4, 0, 0], [0.0, 1.15, 0.18], c1);
  m.addTri([0, 0, -0.4], [0, 0, 0.4], [-0.15, 1.0, 0.0], c2);
  return m.toBuffers();
}

export function buildLanternPostMesh() {
  const m = new MeshAccumulator();
  const wood = [0.36, 0.24, 0.15];
  const glow = [1.0, 0.86, 0.46];
  m.addCylinder(0, -0.3, 0, 0.16, 0.12, 3.6, 6, wood);
  m.addBox(0.38, 3.15, 0, 0.85, 0.14, 0.14, wood);
  m.addBox(0.72, 2.75, 0, 0.34, 0.44, 0.34, glow);
  return m.toBuffers();
}

export function buildRelicMesh() {
  const m = new MeshAccumulator();
  const gold = [1.0, 0.82, 0.24];
  const top = [0, 1.05, 0];
  const bot = [0, -1.05, 0];
  const ring = [
    [0.62, 0, 0],
    [0, 0, 0.62],
    [-0.62, 0, 0],
    [0, 0, -0.62],
  ];
  for (let i = 0; i < 4; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % 4];
    m.addTri(a, b, top, gold);
    m.addTri(b, a, bot, [0.95, 0.62, 0.18]);
  }
  return m.toBuffers();
}

export function buildChevronMesh() {
  const m = new MeshAccumulator();
  const gold = [1.0, 0.86, 0.34];
  m.addQuad([-0.75, 0.1, -0.55], [0, 0.1, 0.65], [0, 0.1, 0.15], [-0.45, 0.1, -0.55], gold);
  m.addQuad([0.75, 0.1, -0.55], [0.45, 0.1, -0.55], [0, 0.1, 0.15], [0, 0.1, 0.65], gold);
  return m.toBuffers();
}

export function buildBirdMesh() {
  const m = new MeshAccumulator();
  const white = [0.96, 0.96, 0.95];
  m.addTri([0, 0, 0.5], [-1.3, 0.18, -0.35], [0, 0, -0.25], white);
  m.addTri([0, 0, 0.5], [0, 0, -0.25], [1.3, 0.18, -0.35], white);
  return m.toBuffers();
}

export function buildRuinArchMesh() {
  const m = new MeshAccumulator();
  const stone = [0.76, 0.72, 0.64];
  m.addBox(-3.0, 3.2, 0, 1.4, 7.0, 1.4, stone);
  m.addBox( 3.0, 3.2, 0, 1.4, 7.0, 1.4, stone);
  m.addBox(0, 6.8, 0, 8.2, 1.25, 1.7, stone);
  return m.toBuffers();
}
