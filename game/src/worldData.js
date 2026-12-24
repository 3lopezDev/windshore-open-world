// World layout, deterministic terrain heightmap, biome masks, spline roads, landmarks, beacons, and relics.

import { clamp, createRng, dist2D, evalCatmullRom2D, fbm2D, lerp, ridgedNoise2D, smoothstep, v3Normalize } from './math.js';

export const WORLD_HALF_SIZE = 280;
export const WORLD_SIZE = WORLD_HALF_SIZE * 2;
export const SEA_LEVEL = 0.0;

// Region & Biome definitions
export const BIOMES = [
  { id: 'cove', name: 'Sunbreak Cove', center: [6, 90], radius: 75, color: '#6ea85e' },
  { id: 'headland', name: 'Saltwatch Headland', center: [135, 108], radius: 68, color: '#5b9963' },
  { id: 'meadow', name: 'Bramblewind Ridge', center: [-122, 12], radius: 85, color: '#b9ac56' },
  { id: 'canyon', name: 'Ochre Aqueduct', center: [118, -86], radius: 82, color: '#cf8250' },
  { id: 'highland', name: 'Highspire Mesa', center: [-8, -142], radius: 95, color: '#6f857b' },
];

// Five Horizon Beacons & major world landmarks (order = recommended quest progression)
export const BEACONS = [
  {
    id: 'harbor',
    name: 'Sunbreak Belltower',
    region: 'Sunbreak Cove',
    x: 16,
    z: 88,
    radius: 5.5,
    kind: 'belltower',
    color: [0.35, 0.9, 0.95],
    desc: 'Coastal watch bell above the harbor cottages.',
    initialLit: true,
    spawnYaw: -2.4,
  },
  {
    id: 'lighthouse',
    name: 'Saltwatch Lighthouse',
    region: 'Saltwatch Headland',
    x: 138,
    z: 112,
    radius: 6.5,
    kind: 'lighthouse',
    color: [1.0, 0.62, 0.25],
    desc: 'Cliffside lantern guiding wind-skiffs across the eastern cove.',
    initialLit: false,
    spawnYaw: -1.8,
  },
  {
    id: 'aqueduct',
    name: 'Sunarch Shrine',
    region: 'Ochre Aqueduct',
    x: 118,
    z: -86,
    radius: 6.5,
    kind: 'shrine',
    color: [1.0, 0.78, 0.22],
    desc: 'Ancient sandstone monolith beneath the grand aqueduct arches.',
    initialLit: false,
    spawnYaw: 2.3,
  },
  {
    id: 'windmill',
    name: 'Millstead Tower',
    region: 'Bramblewind Ridge',
    x: -124,
    z: 16,
    radius: 6.5,
    kind: 'windmill_tower',
    color: [0.95, 0.52, 0.32],
    desc: 'Tall stone ridge-mill turning in the golden meadow trade winds.',
    initialLit: false,
    spawnYaw: 1.4,
  },
  {
    id: 'observatory',
    name: 'Celestial Observatory',
    region: 'Highspire Mesa',
    x: -6,
    z: -146,
    radius: 7.5,
    kind: 'observatory',
    color: [0.42, 0.86, 1.0],
    desc: 'Copper-domed astrolabe summit crowning the northern peaks.',
    initialLit: false,
    spawnYaw: 0.1,
  },
];

// Secondary memorable landmarks (visual storytellers on the horizon and map)
export const EXTRA_LANDMARKS = [
  { id: 'pier', name: 'Harbor Pier', x: -16, z: 146, kind: 'pier' },
  { id: 'village', name: 'Sunbreak Village', x: -4, z: 86, kind: 'village' },
  { id: 'arch_bridge', name: 'Grand Aqueduct', x: 76, z: -72, kind: 'aqueduct' },
  { id: 'cove_bridge', name: 'Saltwatch Bridge', x: 76, z: 102, kind: 'bridge' },
  { id: 'mill_west', name: 'Amber Mill', x: -96, z: -22, kind: 'windmill' },
  { id: 'mill_south', name: 'Clover Mill', x: -84, z: 54, kind: 'windmill' },
  { id: 'canyon_arch', name: 'Redwind Arch', x: 152, z: -18, kind: 'arch' },
  { id: 'overlook', name: 'Wayfarer Overlook', x: -42, z: 108, kind: 'ruin' },
];

// Control points for the main closed island road loop (Catmull-Rom)
const MAIN_LOOP_CONTROL = [
  [-2, 74],
  [36, 86],
  [76, 102],   // crosses Saltwatch Cove Bridge
  [124, 106],  // near Saltwatch Lighthouse
  [142, 52],
  [132, -16],  // Ochre Canyon trail
  [114, -74],  // near Sunarch Shrine
  [66, -70],   // passes through/under Grand Aqueduct gorge
  [28, -108],
  [-6, -132],  // approaches Celestial Observatory
  [-56, -102],
  [-98, -46],
  [-116, 12],  // Millstead Tower
  [-92, 64],
  [-44, 78],
];

// Branch spur roads for richer navigation & discovery
const BRANCH_ROADS = [
  // Harbor pier access road
  [[-2, 74], [-8, 102], [-14, 130]],
  // Wayfarer Overlook scenic spur (start vista!)
  [[-44, 78], [-32, 100], [-14, 114], [12, 104]],
  // Central shortcut trail crossing the valley meadow
  [[-2, 74], [8, 22], [18, -28], [66, -70]],
  // West meadow shortcut to north climb
  [[-98, -46], [-54, -44], [-18, -76], [-6, -132]],
];

function sampleSpline(pts, steps, closed) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    out.push(evalCatmullRom2D(pts, i / steps, closed));
  }
  return out;
}

export const ROAD_MAIN = sampleSpline(MAIN_LOOP_CONTROL, 220, true);
export const ROAD_BRANCHES = BRANCH_ROADS.map((ctrl) => sampleSpline(ctrl, 64, false));
export const ALL_ROADS = [
  { points: ROAD_MAIN, width: 6.2, closed: true },
  ...ROAD_BRANCHES.map((points) => ({ points, width: 4.8, closed: false })),
];

// Build a fast spatial segment list for road distance queries
const roadSegments = [];
for (const road of ALL_ROADS) {
  const pts = road.points;
  for (let i = 0; i < pts.length - 1; i++) {
    roadSegments.push({
      ax: pts[i][0], az: pts[i][1],
      bx: pts[i + 1][0], bz: pts[i + 1][1],
      w: road.width,
    });
  }
}

// Compute distance from (x, z) to nearest road spline
export function getRoadInfo(x, z) {
  let minD = 9999;
  let width = 5.5;
  for (let i = 0; i < roadSegments.length; i++) {
    const s = roadSegments[i];
    const abx = s.bx - s.ax;
    const abz = s.bz - s.az;
    const apx = x - s.ax;
    const apz = z - s.az;
    const lenSq = abx * abx + abz * abz || 1;
    const t = clamp((apx * abx + apz * abz) / lenSq, 0, 1);
    const dx = s.ax + abx * t - x;
    const dz = s.az + abz * t - z;
    const d = Math.hypot(dx, dz);
    if (d < minD) {
      minD = d;
      width = s.w;
    }
  }
  const mask = 1 - smoothstep(width * 0.42, width * 0.96, minD);
  return { dist: minD, width, mask };
}

// Smooth Gaussian hill helper
function bump(x, z, cx, cz, rx, rz, h) {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  const d2 = dx * dx + dz * dz;
  if (d2 > 9) return 0;
  return h * Math.exp(-d2);
}

// Raw natural terrain height before road flattening & bridge clearance
function sampleRawTerrain(x, z) {
  // Base island envelope with coves & peninsulas
  const r = Math.hypot(x * 0.96, z * 1.02);
  const coastNoise = (fbm2D(x * 0.0085 + 11.3, z * 0.0085 + 4.7, 3) - 0.5) * 62;
  const islandMask = 1 - smoothstep(115, 224 + coastNoise, r);

  // Carve main island base above sea level
  let h = lerp(-14.5, 6.2, islandMask);

  // Rolling meadow & valley undulation
  h += (fbm2D(x * 0.015 + 3.1, z * 0.015 + 8.9, 4) - 0.46) * 14 * islandMask;
  h += (ridgedNoise2D(x * 0.022 + 21, z * 0.022 - 7, 3) - 0.35) * 7.5 * islandMask;

  // Sculpt iconic landforms to guarantee crisp silhouettes and readable horizons
  // 1. Highspire Mesa (North observatory peak)
  h += bump(x, z, -6, -148, 72, 62, 34);
  h += bump(x, z, -6, -146, 28, 26, 9); // plateau crown

  // 2. Saltwatch Headland (East-South lighthouse peninsula)
  h += bump(x, z, 138, 112, 48, 44, 17);
  h += bump(x, z, 138, 112, 16, 16, 4.5);

  // 3. Bramblewind Ridge (West windmill hills)
  h += bump(x, z, -124, 14, 62, 68, 21);
  h += bump(x, z, -96, -24, 42, 38, 10);
  h += bump(x, z, -84, 54, 34, 34, 7.5);

  // 4. Ochre Canyon & Mesas (North-East aqueduct zone)
  h += bump(x, z, 128, -88, 58, 54, 18);
  h += bump(x, z, 162, -26, 46, 52, 22);
  h += bump(x, z, 72, -126, 40, 34, 16);

  // 5. Dramatic gorge under the Grand Aqueduct
  const gorgeMask = Math.exp(-Math.pow((x - 76) / 18, 2) - Math.pow((z + 72) / 40, 2));
  h -= gorgeMask * 7.5;

  // 6. Sunbreak Harbor Cove & scenic channel (East-South between village & lighthouse)
  h -= bump(x, z, -14, 152, 38, 30, 14);
  h -= bump(x, z, 76, 108, 24, 44, 13.5); // channel spanned by Saltwatch Bridge!

  // 7. Wayfarer Overlook knob (South-West hero start vista!)
  h += bump(x, z, -36, 104, 32, 28, 11.5);

  // 8. Distant framing sea stacks around the archipelago horizon
  h += bump(x, z, -205, -165, 22, 20, 34);
  h += bump(x, z, 215, -150, 26, 22, 38);
  h += bump(x, z, 215, 165, 20, 18, 28);
  h += bump(x, z, -210, 155, 24, 20, 30);

  // Softly flatten Beacon pads so structures never float or clip
  for (const b of BEACONS) {
    const d = dist2D(x, z, b.x, b.z);
    if (d < 20) {
      const target = b.id === 'observatory' ? 37.5
        : b.id === 'lighthouse' ? 14.5
        : b.id === 'windmill' ? 22.0
        : b.id === 'aqueduct' ? 14.8
        : 7.4;
      const t = 1 - smoothstep(8.5, 20, d);
      h = lerp(h, target, t * 0.9);
    }
  }

  // Flat village courtyard
  const vd = dist2D(x, z, -4, 82);
  if (vd < 28) {
    h = lerp(h, 6.8, (1 - smoothstep(14, 28, vd)) * 0.85);
  }

  // Flat harbor pier beach approach
  const pd = dist2D(x, z, -12, 128);
  if (pd < 22) {
    h = lerp(h, 2.2, (1 - smoothstep(9, 22, pd)) * 0.72);
  }

  // Keep world outer edge underwater
  const edge = smoothstep(235, 275, Math.max(Math.abs(x), Math.abs(z)));
  h = lerp(h, -16, edge);

  return h;
}

// Bridge deck elevation check (returns height if standing on a bridge deck)
export function getBridgeDeckHeight(x, z) {
  // Saltwatch Cove Bridge spanning x in [50..102], z ~ 102
  if (x >= 49 && x <= 103 && Math.abs(z - 102) <= 5.6) {
    const t = (x - 49) / 54;
    const arch = Math.sin(t * Math.PI) * 3.4;
    return 5.4 + arch;
  }
  return null;
}

// Cached heightfield grid for ultra-fast sampling & identical rendering/physics
const GRID_RES = 225;
const heightGrid = new Float32Array(GRID_RES * GRID_RES);
const roadMaskGrid = new Float32Array(GRID_RES * GRID_RES);
const normalGrid = new Float32Array(GRID_RES * GRID_RES * 3);

function gridIndex(gx, gz) {
  return gz * GRID_RES + gx;
}

export function buildTerrainCache() {
  // Pass 1: raw heights & road mask
  for (let gz = 0; gz < GRID_RES; gz++) {
    const z = -WORLD_HALF_SIZE + (gz / (GRID_RES - 1)) * WORLD_SIZE;
    for (let gx = 0; gx < GRID_RES; gx++) {
      const x = -WORLD_HALF_SIZE + (gx / (GRID_RES - 1)) * WORLD_SIZE;
      const idx = gridIndex(gx, gz);
      const rawH = sampleRawTerrain(x, z);
      const road = getRoadInfo(x, z);
      // Keep roads dry above sea level except inside bridge channel
      let h = rawH;
      if (road.mask > 0.01 && Math.abs(x - 76) > 22) {
        const minDry = Math.max(h, 2.2);
        h = lerp(h, minDry, road.mask * 0.4);
      }
      heightGrid[idx] = h;
      roadMaskGrid[idx] = road.mask;
    }
  }

  // Pass 2: smooth road corridors gently so driving feels velvety
  const smoothed = new Float32Array(heightGrid);
  for (let gz = 1; gz < GRID_RES - 1; gz++) {
    for (let gx = 1; gx < GRID_RES - 1; gx++) {
      const idx = gridIndex(gx, gz);
      const rm = roadMaskGrid[idx];
      if (rm > 0.05) {
        const avg = (
          heightGrid[idx] * 2 +
          heightGrid[idx - 1] +
          heightGrid[idx + 1] +
          heightGrid[idx - GRID_RES] +
          heightGrid[idx + GRID_RES]
        ) / 6;
        smoothed[idx] = lerp(heightGrid[idx], avg, rm * 0.72);
      }
    }
  }
  heightGrid.set(smoothed);

  // Pass 3: compute vertex normals
  const step = WORLD_SIZE / (GRID_RES - 1);
  for (let gz = 0; gz < GRID_RES; gz++) {
    for (let gx = 0; gx < GRID_RES; gx++) {
      const hL = heightGrid[gridIndex(Math.max(0, gx - 1), gz)];
      const hR = heightGrid[gridIndex(Math.min(GRID_RES - 1, gx + 1), gz)];
      const hD = heightGrid[gridIndex(gx, Math.max(0, gz - 1))];
      const hU = heightGrid[gridIndex(gx, Math.min(GRID_RES - 1, gz + 1))];
      const n = v3Normalize([hL - hR, step * 2, hD - hU]);
      const o = gridIndex(gx, gz) * 3;
      normalGrid[o] = n[0];
      normalGrid[o + 1] = n[1];
      normalGrid[o + 2] = n[2];
    }
  }
}

buildTerrainCache();

export function getTerrainHeight(x, z) {
  const u = clamp((x + WORLD_HALF_SIZE) / WORLD_SIZE, 0, 1) * (GRID_RES - 1);
  const v = clamp((z + WORLD_HALF_SIZE) / WORLD_SIZE, 0, 1) * (GRID_RES - 1);
  const x0 = Math.floor(u);
  const z0 = Math.floor(v);
  const x1 = Math.min(GRID_RES - 1, x0 + 1);
  const z1 = Math.min(GRID_RES - 1, z0 + 1);
  const fx = u - x0;
  const fz = v - z0;

  const h00 = heightGrid[gridIndex(x0, z0)];
  const h10 = heightGrid[gridIndex(x1, z0)];
  const h01 = heightGrid[gridIndex(x0, z1)];
  const h11 = heightGrid[gridIndex(x1, z1)];
  return lerp(lerp(h00, h10, fx), lerp(h01, h11, fx), fz);
}

// Effective walkable/driveable ground height including bridges and pier
export function getGroundHeight(x, z) {
  let h = getTerrainHeight(x, z);
  const bridge = getBridgeDeckHeight(x, z);
  if (bridge !== null && bridge > h) h = bridge;
  // Harbor wooden pier
  if (x >= -20.5 && x <= -11.5 && z >= 126 && z <= 162) {
    h = Math.max(h, 2.3);
  }
  return h;
}

export function getTerrainNormal(x, z) {
  const u = clamp((x + WORLD_HALF_SIZE) / WORLD_SIZE, 0, 1) * (GRID_RES - 1);
  const v = clamp((z + WORLD_HALF_SIZE) / WORLD_SIZE, 0, 1) * (GRID_RES - 1);
  const x0 = Math.round(u);
  const z0 = Math.round(v);
  const o = gridIndex(x0, z0) * 3;
  return [normalGrid[o], normalGrid[o + 1], normalGrid[o + 2]];
}

export function getRoadMaskAt(x, z) {
  const u = clamp((x + WORLD_HALF_SIZE) / WORLD_SIZE, 0, 1) * (GRID_RES - 1);
  const v = clamp((z + WORLD_HALF_SIZE) / WORLD_SIZE, 0, 1) * (GRID_RES - 1);
  return roadMaskGrid[gridIndex(Math.round(u), Math.round(v))];
}

// Biome weights for vertex coloring & prop placement: [canyon, meadow, highland]
export function getBiomeWeights(x, z) {
  const canyon = smoothstep(45, 130, x) * smoothstep(25, -75, z);
  const meadow = smoothstep(-20, -110, x) * (1 - smoothstep(40, 130, Math.abs(z - 12)));
  const highland = smoothstep(-45, -130, z) * (1 - canyon * 0.45);
  return { canyon, meadow, highland };
}

export function getRegionName(x, z) {
  let best = BIOMES[0];
  let bestD = Infinity;
  for (const b of BIOMES) {
    const d = dist2D(x, z, b.center[0], b.center[1]) / b.radius;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best.name;
}

// 16 collectible Sun Relics placed along scenic landmarks, ridges, bridges, and ruins
export const RELICS = [
  { id: 'r1', x: -16, z: 158, yOff: 1.6, label: 'Pier Lantern Shard' },
  { id: 'r2', x: 76, z: 102, yOff: 1.9, label: 'Saltwatch Arch Relic', onBridge: true },
  { id: 'r3', x: 156, z: 126, yOff: 1.6, label: 'Beacon Cliff Shard' },
  { id: 'r4', x: 148, z: 54, yOff: 1.6, label: 'Sea Breeze Relic' },
  { id: 'r5', x: 150, z: -18, yOff: 1.8, label: 'Redwind Arch Shard' },
  { id: 'r6', x: 112, z: -68, yOff: 1.6, label: 'Aqueduct Basin Relic' },
  { id: 'r7', x: 76, z: -72, yOff: 1.8, label: 'Gorge Whisper Shard' },
  { id: 'r8', x: 52, z: -124, yOff: 1.6, label: 'Mesa Overlook Relic' },
  { id: 'r9', x: 8, z: -166, yOff: 1.6, label: 'Summit Crest Shard' },
  { id: 'r10', x: -56, z: -104, yOff: 1.6, label: 'Pine Switchback Relic' },
  { id: 'r11', x: -96, z: -22, yOff: 1.6, label: 'Amber Mill Shard' },
  { id: 'r12', x: -146, z: 32, yOff: 1.6, label: 'West Cliff Relic' },
  { id: 'r13', x: -84, z: 54, yOff: 1.6, label: 'Clover Mill Shard' },
  { id: 'r14', x: -42, z: 108, yOff: 1.7, label: 'Wayfarer Relic' },
  { id: 'r15', x: 14, z: 14, yOff: 1.6, label: 'Crossroads Shard' },
  { id: 'r16', x: 24, z: -38, yOff: 1.6, label: 'Valley Runestone' },
].map((r) => ({
  ...r,
  y: (r.onBridge ? getBridgeDeckHeight(r.x, r.z) ?? getTerrainHeight(r.x, r.z) : getGroundHeight(r.x, r.z)) + r.yOff,
  collected: false,
}));

// Static village cottage placements
export const COTTAGES = [
  { x: -14, z: 88, yaw: 0.45, color: [0.95, 0.90, 0.80], roof: [0.78, 0.34, 0.24], scale: 1.05 },
  { x: -18, z: 72, yaw: 1.15, color: [0.93, 0.87, 0.74], roof: [0.72, 0.30, 0.22], scale: 0.95 },
  { x: 12, z: 66, yaw: -0.9, color: [0.96, 0.92, 0.84], roof: [0.80, 0.38, 0.22], scale: 1.0 },
  { x: 24, z: 104, yaw: -2.2, color: [0.90, 0.85, 0.76], roof: [0.68, 0.32, 0.24], scale: 0.92 },
  { x: -4, z: 112, yaw: 0.15, color: [0.94, 0.88, 0.77], roof: [0.76, 0.35, 0.25], scale: 0.9 },
  { x: 118, z: 118, yaw: -2.4, color: [0.95, 0.91, 0.85], roof: [0.24, 0.48, 0.56], scale: 0.92 }, // lighthouse keeper's house
  { x: -112, z: 28, yaw: 1.05, color: [0.94, 0.88, 0.74], roof: [0.68, 0.38, 0.22], scale: 0.94 }, // miller's cottage
];

// Generate deterministic trees, rocks, lanterns, and moored boats
export function generateWorldProps() {
  const rng = createRng(40261224);
  const pines = [];
  const oaks = [];
  const rocks = [];
  const tufts = [];
  const lanterns = [];

  const isNearSpecial = (x, z, pad = 10) => {
    for (const b of BEACONS) if (dist2D(x, z, b.x, b.z) < pad + b.radius) return true;
    for (const c of COTTAGES) if (dist2D(x, z, c.x, c.z) < pad + 4) return true;
    if (getBridgeDeckHeight(x, z) !== null) return true;
    if (getRoadMaskAt(x, z) > 0.12) return true;
    if (dist2D(x, z, -36, 104) < 11) return true; // keep hero vista clear
    return false;
  };

  // Trees (pines on highlands/ridges, oaks in meadows/coves)
  for (let i = 0; i < 1100; i++) {
    const x = (rng() * 2 - 1) * 215;
    const z = (rng() * 2 - 1) * 205;
    const h = getTerrainHeight(x, z);
    if (h < 2.1 || h > 34) continue;
    const n = getTerrainNormal(x, z);
    if (n[1] < 0.78) continue;
    if (isNearSpecial(x, z, 7.5)) continue;
    const bw = getBiomeWeights(x, z);
    // Keep Ochre Canyon mostly sparse/rocky
    if (bw.canyon > 0.55 && rng() < 0.78) continue;

    const scale = 0.8 + rng() * 0.85;
    const yaw = rng() * Math.PI * 2;
    if (bw.highland > 0.35 || h > 16) {
      pines.push({ x, y: h - 0.25, z, scale, yaw, tint: rng() });
    } else if (bw.canyon < 0.45) {
      oaks.push({ x, y: h - 0.2, z, scale, yaw, tint: rng() });
    }
  }

  // Stylized boulders & canyon outcrops
  for (let i = 0; i < 360; i++) {
    const x = (rng() * 2 - 1) * 235;
    const z = (rng() * 2 - 1) * 225;
    const h = getTerrainHeight(x, z);
    if (h < -0.5) continue;
    if (isNearSpecial(x, z, 6.5)) continue;
    const bw = getBiomeWeights(x, z);
    const scale = 0.7 + rng() * (bw.canyon > 0.35 ? 2.8 : 1.7);
    rocks.push({
      x, y: h - scale * 0.28, z,
      sx: scale * (0.9 + rng() * 0.5),
      sy: scale * (0.65 + rng() * 0.55),
      sz: scale * (0.9 + rng() * 0.5),
      yaw: rng() * Math.PI * 2,
      canyon: bw.canyon,
    });
  }

  // Grass tufts near trails & meadows
  for (let i = 0; i < 650; i++) {
    const x = (rng() * 2 - 1) * 190;
    const z = (rng() * 2 - 1) * 175;
    const h = getTerrainHeight(x, z);
    if (h < 1.8 || h > 25) continue;
    if (getRoadMaskAt(x, z) > 0.28) continue;
    const bw = getBiomeWeights(x, z);
    if (bw.canyon > 0.6) continue;
    tufts.push({ x, y: h - 0.05, z, scale: 0.7 + rng() * 0.75, yaw: rng() * Math.PI * 2, warm: bw.meadow });
  }

  // Lantern posts lining the main loop road at rhythmic scenic intervals
  for (let i = 0; i < ROAD_MAIN.length; i += 10) {
    const p = ROAD_MAIN[i];
    const next = ROAD_MAIN[(i + 1) % ROAD_MAIN.length];
    const dx = next[0] - p[0];
    const dz = next[1] - p[1];
    const len = Math.hypot(dx, dz) || 1;
    const side = i % 20 === 0 ? 1 : -1;
    const lx = p[0] + (-dz / len) * 5.0 * side;
    const lz = p[1] + (dx / len) * 5.0 * side;
    if (getBridgeDeckHeight(lx, lz) !== null) continue;
    const ly = getTerrainHeight(lx, lz);
    if (ly < 1.0) continue;
    lanterns.push({ x: lx, y: ly, z: lz, yaw: Math.atan2(dx, dz) });
  }

  // Sailboats moored peacefully in Sunbreak Cove & around Saltwatch
  const boats = [
    { x: -34, z: 158, yaw: 0.5, scale: 1.1 },
    { x: 2, z: 168, yaw: -0.9, scale: 0.95 },
    { x: 46, z: 150, yaw: 2.1, scale: 1.0 },
    { x: 98, z: 152, yaw: -0.4, scale: 1.05 },
    { x: -78, z: 128, yaw: 1.2, scale: 0.9 },
  ];

  // Route guide path from Sunbreak Village to Saltwatch, etc.
  return { pines, oaks, rocks, tufts, lanterns, boats };
}

// Compute a crisp ordered polyline route on the road network from (sx, sz) to (tx, tz)
export function computeRoutePoints(sx, sz, tx, tz) {
  // Snap start and target to nearest index along ROAD_MAIN
  const n = ROAD_MAIN.length;
  let si = 0, ti = 0;
  let sBest = Infinity, tBest = Infinity;
  for (let i = 0; i < n; i++) {
    const p = ROAD_MAIN[i];
    const ds = dist2D(sx, sz, p[0], p[1]);
    const dt = dist2D(tx, tz, p[0], p[1]);
    if (ds < sBest) { sBest = ds; si = i; }
    if (dt < tBest) { tBest = dt; ti = i; }
  }

  const fwd = (ti - si + n) % n;
  const bwd = (si - ti + n) % n;
  const step = fwd <= bwd ? 1 : -1;
  const count = Math.min(fwd, bwd);

  const pts = [[sx, sz]];
  if (sBest > 14 || count > 2) {
    for (let k = 0; k <= count; k += 2) {
      const p = ROAD_MAIN[(si + k * step + n) % n];
      pts.push([p[0], p[1]]);
    }
  }
  pts.push([tx, tz]);
  return pts;
}

export { GRID_RES, heightGrid, roadMaskGrid, normalGrid };
