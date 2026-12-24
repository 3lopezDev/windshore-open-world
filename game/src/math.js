// Core vector, matrix, noise, and spline math helpers (zero dependencies).

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function lerpAngle(a, b, t) {
  return a + angleDiff(a, b) * t;
}

export function dist2D(ax, az, bx, bz) {
  return Math.hypot(bx - ax, bz - az);
}

export function dist3D(ax, ay, az, bx, by, bz) {
  return Math.hypot(bx - ax, by - ay, bz - az);
}

// Deterministic seeded PRNG (Mulberry32)
export function createRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministic 2D hash and smooth value noise
function hash2(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

export function fbm2D(x, z, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

export function ridgedNoise2D(x, z, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise2D(x * freq, z * freq) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return sum / norm;
}

// Catmull-Rom 2D spline evaluation
export function evalCatmullRom2D(pts, t, closed = false) {
  const n = pts.length;
  const total = closed ? n : n - 1;
  const scaled = clamp(t, 0, 1) * total;
  let i = Math.floor(scaled);
  if (i >= total) i = total - 1;
  const f = scaled - i;

  const get = (idx) => {
    if (closed) return pts[((idx % n) + n) % n];
    return pts[clamp(idx, 0, n - 1)];
  };

  const p0 = get(i - 1);
  const p1 = get(i);
  const p2 = get(i + 1);
  const p3 = get(i + 2);

  const f2 = f * f;
  const f3 = f2 * f;

  const x =
    0.5 *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * f +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * f2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * f3);
  const z =
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * f +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * f2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * f3);
  return [x, z];
}

// Vector 3 utilities
export function v3Normalize(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function v3Cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function v3Sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function v3Dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

// Column-major 4x4 matrix utilities
export function m4Identity(out = new Float32Array(16)) {
  out.fill(0);
  out[0] = 1;
  out[5] = 1;
  out[10] = 1;
  out[15] = 1;
  return out;
}

export function m4Perspective(fovRad, aspect, near, far, out = new Float32Array(16)) {
  const f = 1 / Math.tan(fovRad * 0.5);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

export function m4Ortho(left, right, bottom, top, near, far, out = new Float32Array(16)) {
  const lr = 1 / (left - right);
  const bt = 1 / (bottom - top);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = -2 * lr;
  out[5] = -2 * bt;
  out[10] = 2 * nf;
  out[12] = (left + right) * lr;
  out[13] = (top + bottom) * bt;
  out[14] = (far + near) * nf;
  out[15] = 1;
  return out;
}

export function m4LookAt(eye, target, up, out = new Float32Array(16)) {
  const zAxis = v3Normalize(v3Sub(eye, target));
  const xAxis = v3Normalize(v3Cross(up, zAxis));
  const yAxis = v3Cross(zAxis, xAxis);

  out[0] = xAxis[0]; out[1] = yAxis[0]; out[2] = zAxis[0]; out[3] = 0;
  out[4] = xAxis[1]; out[5] = yAxis[1]; out[6] = zAxis[1]; out[7] = 0;
  out[8] = xAxis[2]; out[9] = yAxis[2]; out[10] = zAxis[2]; out[11] = 0;
  out[12] = -v3Dot(xAxis, eye);
  out[13] = -v3Dot(yAxis, eye);
  out[14] = -v3Dot(zAxis, eye);
  out[15] = 1;
  return out;
}

export function m4Multiply(a, b, out = new Float32Array(16)) {
  const r = out === a || out === b ? new Float32Array(16) : out;
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    r[col * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
    r[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
    r[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    r[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  if (r !== out) out.set(r);
  return out;
}

export function m4ComposeTRS(tx, ty, tz, rx, ry, rz, sx, sy, sz, out = new Float32Array(16)) {
  // Rotation order: Y (yaw) * X (pitch) * Z (roll)
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cz = Math.cos(rz), szr = Math.sin(rz);

  const m00 = cy * cz + syr * sxr * szr;
  const m01 = -cy * szr + syr * sxr * cz;
  const m02 = syr * cx;

  const m10 = cx * szr;
  const m11 = cx * cz;
  const m12 = -sxr;

  const m20 = -syr * cz + cy * sxr * szr;
  const m21 = syr * szr + cy * sxr * cz;
  const m22 = cy * cx;

  out[0] = m00 * sx; out[1] = m10 * sx; out[2] = m20 * sx; out[3] = 0;
  out[4] = m01 * sy; out[5] = m11 * sy; out[6] = m21 * sy; out[7] = 0;
  out[8] = m02 * sz; out[9] = m12 * sz; out[10] = m22 * sz; out[11] = 0;
  out[12] = tx;      out[13] = ty;      out[14] = tz;       out[15] = 1;
  return out;
}

export function m4FromBasis(pos, right, up, forward, sx = 1, sy = 1, sz = 1, out = new Float32Array(16)) {
  out[0] = right[0] * sx;   out[1] = right[1] * sx;   out[2] = right[2] * sx;   out[3] = 0;
  out[4] = up[0] * sy;      out[5] = up[1] * sy;      out[6] = up[2] * sy;      out[7] = 0;
  out[8] = forward[0] * sz; out[9] = forward[1] * sz; out[10] = forward[2] * sz; out[11] = 0;
  out[12] = pos[0];         out[13] = pos[1];         out[14] = pos[2];         out[15] = 1;
  return out;
}

export function projectPointToScreen(wx, wy, wz, viewProj, width, height) {
  const cx = viewProj[0] * wx + viewProj[4] * wy + viewProj[8] * wz + viewProj[12];
  const cy = viewProj[1] * wx + viewProj[5] * wy + viewProj[9] * wz + viewProj[13];
  const cw = viewProj[3] * wx + viewProj[7] * wy + viewProj[11] * wz + viewProj[15];
  if (cw <= 0.1) return null;
  const nx = cx / cw;
  const ny = cy / cw;
  return {
    x: (nx * 0.5 + 0.5) * width,
    y: (-ny * 0.5 + 0.5) * height,
    depth: cw,
    visible: nx >= -1.05 && nx <= 1.05 && ny >= -1.05 && ny <= 1.05,
  };
}
