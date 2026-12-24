// WebGL2 rendering engine for Windshore:
// 2048x2048 shadow mapping, sky dome, biome-splatted terrain, animated water,
// articulated character & Sky-Glider, Wind-Skiff Rover, landmarks, props, beams, route chevrons, and particles.

import {
  m4ComposeTRS,
  m4FromBasis,
  m4Identity,
  m4LookAt,
  m4Multiply,
  m4Ortho,
  m4Perspective,
  v3Normalize,
} from './math.js';
import {
  BEAM_FS,
  BEAM_VS,
  LIT_FS,
  LIT_VS,
  PARTICLE_FS,
  PARTICLE_VS,
  SHADOW_FS,
  SHADOW_VS,
  SKY_FS,
  SKY_VS,
  TERRAIN_FS,
  TERRAIN_VS,
  WATER_FS,
  WATER_VS,
} from './shaders.js';
import {
  buildAqueductMesh,
  buildAstrolabeRingMesh,
  buildBeamCylinder,
  buildBelltowerMesh,
  buildBirdMesh,
  buildBoatMesh,
  buildBridgeMesh,
  buildCharacterMeshes,
  buildChevronMesh,
  buildCottageMesh,
  buildLanternPostMesh,
  buildLighthouseMesh,
  buildOakMesh,
  buildObservatoryMesh,
  buildPierMesh,
  buildPineMesh,
  buildRelicMesh,
  buildRockArchMesh,
  buildRockMesh,
  buildRoverMeshes,
  buildRuinArchMesh,
  buildShrineMesh,
  buildSkyCube,
  buildTerrainMesh,
  buildTuftMesh,
  buildWaterMesh,
  buildWindmillSailsMesh,
  buildWindmillTowerMesh,
} from './meshBuilder.js';
import { COTTAGES, generateWorldProps, getTerrainHeight } from './worldData.js';

export const LIGHTING_PRESETS = [
  {
    name: 'Golden Hour',
    sunDir: v3Normalize([0.62, 0.44, 0.65]),
    sunColor: [1.0, 0.88, 0.68],
    skyZenith: [0.16, 0.44, 0.78],
    skyHorizon: [0.94, 0.78, 0.64],
    ambientSky: [0.48, 0.60, 0.78],
    ambientGround: [0.28, 0.24, 0.19],
    fogColor: [0.85, 0.80, 0.74],
    fogDensity: 0.00235,
  },
  {
    name: 'Morning Breeze',
    sunDir: v3Normalize([0.48, 0.64, -0.58]),
    sunColor: [1.0, 0.96, 0.86],
    skyZenith: [0.12, 0.46, 0.84],
    skyHorizon: [0.74, 0.88, 0.96],
    ambientSky: [0.54, 0.68, 0.84],
    ambientGround: [0.30, 0.28, 0.24],
    fogColor: [0.76, 0.86, 0.94],
    fogDensity: 0.00205,
  },
  {
    name: 'Amber Sunset',
    sunDir: v3Normalize([-0.74, 0.20, 0.64]),
    sunColor: [1.0, 0.62, 0.34],
    skyZenith: [0.20, 0.22, 0.52],
    skyHorizon: [0.96, 0.56, 0.36],
    ambientSky: [0.44, 0.36, 0.54],
    ambientGround: [0.24, 0.16, 0.14],
    fogColor: [0.88, 0.58, 0.44],
    fogDensity: 0.00265,
  },
  {
    name: 'Blue Twilight',
    sunDir: v3Normalize([-0.42, 0.36, -0.82]),
    sunColor: [0.68, 0.78, 1.0],
    skyZenith: [0.05, 0.09, 0.24],
    skyHorizon: [0.24, 0.34, 0.56],
    ambientSky: [0.22, 0.30, 0.48],
    ambientGround: [0.10, 0.12, 0.18],
    fogColor: [0.18, 0.26, 0.42],
    fogDensity: 0.00285,
  },
];

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(`Shader error: ${gl.getShaderInfoLog(s)}`);
  }
  return s;
}

function createProgram(gl, vsSrc, fsSrc) {
  const p = gl.createProgram();
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(p)}`);
  }
  return p;
}

function uploadLitMesh(gl, data) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const makeBuf = (loc, arr, size) => {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  };

  makeBuf(0, data.positions, 3);
  makeBuf(1, data.normals, 3);
  makeBuf(2, data.colors, 3);

  gl.bindVertexArray(null);
  return { vao, count: data.count };
}

export class WorldRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is required to play Windshore.');
    this.gl = gl;

    this.shadowSize = 2048;
    this.presetIndex = 0;
    this.viewProj = m4Identity();
    this.lightVP = m4Identity();
    this.tmpMat = m4Identity();

    this._initPrograms();
    this._initShadowMap();
    this._initMeshes();
    this._initParticles();
    this._initWorldInstances();
    this._initBirds();
  }

  _initPrograms() {
    const gl = this.gl;
    this.pShadow = createProgram(gl, SHADOW_VS, SHADOW_FS);
    this.pSky = createProgram(gl, SKY_VS, SKY_FS);
    this.pTerrain = createProgram(gl, TERRAIN_VS, TERRAIN_FS);
    this.pWater = createProgram(gl, WATER_VS, WATER_FS);
    this.pLit = createProgram(gl, LIT_VS, LIT_FS);
    this.pBeam = createProgram(gl, BEAM_VS, BEAM_FS);
    this.pParticle = createProgram(gl, PARTICLE_VS, PARTICLE_FS);

    this.loc = (prog, name) => gl.getUniformLocation(prog, name);
  }

  _initShadowMap() {
    const gl = this.gl;
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  _initMeshes() {
    const gl = this.gl;

    // Terrain
    const tData = buildTerrainMesh();
    this.terrainVao = gl.createVertexArray();
    gl.bindVertexArray(this.terrainVao);
    const addAttr = (loc, arr, size) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    addAttr(0, tData.positions, 3);
    addAttr(1, tData.normals, 3);
    addAttr(2, tData.biomes, 4);
    const tIdx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tData.indices, gl.STATIC_DRAW);
    this.terrainCount = tData.indices.length;

    // Water
    const wData = buildWaterMesh();
    this.waterVao = gl.createVertexArray();
    gl.bindVertexArray(this.waterVao);
    addAttr(0, wData.positions, 3);
    addAttr(1, wData.depths, 1);
    const wIdx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, wData.indices, gl.STATIC_DRAW);
    this.waterCount = wData.indices.length;

    // Sky dome
    const skyPos = buildSkyCube();
    this.skyVao = gl.createVertexArray();
    gl.bindVertexArray(this.skyVao);
    addAttr(0, skyPos, 3);

    // Beam cylinder
    const beam = buildBeamCylinder();
    this.beamVao = gl.createVertexArray();
    gl.bindVertexArray(this.beamVao);
    addAttr(0, beam.positions, 3);
    addAttr(1, beam.normals, 3);
    this.beamCount = beam.count;
    gl.bindVertexArray(null);

    // Character & Rover
    const charParts = buildCharacterMeshes();
    this.mCharBody = uploadLitMesh(gl, charParts.body);
    this.mCharScarf = uploadLitMesh(gl, charParts.scarfTail);
    this.mCharLeg = uploadLitMesh(gl, charParts.leg);
    this.mCharArm = uploadLitMesh(gl, charParts.arm);
    this.mGlider = uploadLitMesh(gl, charParts.glider);

    const roverParts = buildRoverMeshes();
    this.mRoverChassis = uploadLitMesh(gl, roverParts.chassis);
    this.mRoverWheel = uploadLitMesh(gl, roverParts.wheel);

    // Landmarks & architecture
    this.mBelltower = uploadLitMesh(gl, buildBelltowerMesh());
    this.mLighthouse = uploadLitMesh(gl, buildLighthouseMesh());
    this.mWindmill = uploadLitMesh(gl, buildWindmillTowerMesh());
    this.mSails = uploadLitMesh(gl, buildWindmillSailsMesh());
    this.mAqueduct = uploadLitMesh(gl, buildAqueductMesh());
    this.mShrine = uploadLitMesh(gl, buildShrineMesh());
    this.mObservatory = uploadLitMesh(gl, buildObservatoryMesh());
    this.mRingOuter = uploadLitMesh(gl, buildAstrolabeRingMesh(10.5, 0.34));
    this.mRingInner = uploadLitMesh(gl, buildAstrolabeRingMesh(8.4, 0.28));
    this.mBridge = uploadLitMesh(gl, buildBridgeMesh());
    this.mPier = uploadLitMesh(gl, buildPierMesh());
    this.mBoat = uploadLitMesh(gl, buildBoatMesh());
    this.mRockArch = uploadLitMesh(gl, buildRockArchMesh());
    this.mRuinArch = uploadLitMesh(gl, buildRuinArchMesh());

    // Foliage, props & collectibles
    this.mPines = [uploadLitMesh(gl, buildPineMesh(0.2)), uploadLitMesh(gl, buildPineMesh(0.8))];
    this.mOaks = [uploadLitMesh(gl, buildOakMesh(0.12)), uploadLitMesh(gl, buildOakMesh(0.85))];
    this.mRocks = [uploadLitMesh(gl, buildRockMesh(false)), uploadLitMesh(gl, buildRockMesh(true))];
    this.mTuft = uploadLitMesh(gl, buildTuftMesh());
    this.mLantern = uploadLitMesh(gl, buildLanternPostMesh());
    this.mRelic = uploadLitMesh(gl, buildRelicMesh());
    this.mChevron = uploadLitMesh(gl, buildChevronMesh());
    this.mBird = uploadLitMesh(gl, buildBirdMesh());

    // Cottages with varied walls & roofs
    this.cottageMeshes = COTTAGES.map((c) => ({
      mesh: uploadLitMesh(gl, buildCottageMesh(c.color, c.roof)),
      model: m4ComposeTRS(c.x, getTerrainHeight(c.x, c.z) - 0.15, c.z, 0, c.yaw, 0, c.scale, c.scale, c.scale),
    }));
  }

  _initParticles() {
    const gl = this.gl;
    this.particleVao = gl.createVertexArray();
    gl.bindVertexArray(this.particleVao);

    this.pPosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, 520 * 3 * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    this.pSizeBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pSizeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, 520 * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);

    this.pColBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pColBuf);
    gl.bufferData(gl.ARRAY_BUFFER, 520 * 4 * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  _initWorldInstances() {
    const props = generateWorldProps();
    this.pines = props.pines.map((p) => ({
      model: m4ComposeTRS(p.x, p.y, p.z, 0, p.yaw, 0, p.scale, p.scale, p.scale),
      v: p.tint > 0.5 ? 1 : 0,
      x: p.x, z: p.z,
    }));
    this.oaks = props.oaks.map((p) => ({
      model: m4ComposeTRS(p.x, p.y, p.z, 0, p.yaw, 0, p.scale, p.scale, p.scale),
      v: p.tint > 0.55 ? 1 : 0,
      x: p.x, z: p.z,
    }));
    this.rocks = props.rocks.map((r) => ({
      model: m4ComposeTRS(r.x, r.y, r.z, 0, r.yaw, 0, r.sx, r.sy, r.sz),
      v: r.canyon > 0.35 ? 1 : 0,
      x: r.x, z: r.z,
    }));
    this.tufts = props.tufts.map((t) => ({
      model: m4ComposeTRS(t.x, t.y, t.z, 0, t.yaw, 0, t.scale, t.scale, t.scale),
      x: t.x, z: t.z,
    }));
    this.lanterns = props.lanterns.map((l) => ({
      model: m4ComposeTRS(l.x, l.y, l.z, 0, l.yaw, 0, 1, 1, 1),
      x: l.x, z: l.z,
    }));
    this.boats = props.boats;

    // Precompute static landmark matrices
    this.mBridgeModel = m4ComposeTRS(76, 0, 102, 0, 0, 0, 1, 1, 1);
    this.mPierModel = m4ComposeTRS(-16, 0, 144, 0, 0, 0, 1, 1, 1);
    this.mAqueductModel = m4ComposeTRS(76, getTerrainHeight(76, -72) - 1.5, -72, 0, Math.PI * 0.5, 0, 1, 1, 1);
    this.mRockArchModel = m4ComposeTRS(152, getTerrainHeight(152, -18) - 2.0, -18, 0, 0.35, 0, 1.15, 1.15, 1.15);
    this.mOverlookArch = m4ComposeTRS(-42, getTerrainHeight(-42, 108) - 0.5, 108, 0, 0.72, 0, 1.1, 1.1, 1.1);

    this.extraWindmills = [
      { x: -96, z: -22, y: getTerrainHeight(-96, -22), yaw: 0.9, scale: 0.92 },
      { x: -84, z: 54, y: getTerrainHeight(-84, 54), yaw: 1.5, scale: 0.85 },
    ];
  }

  _initBirds() {
    this.birds = [];
    const centers = [
      [138, 112, 34, 24],
      [-6, -146, 62, 28],
      [76, -72, 32, 30],
      [-12, 128, 22, 26],
      [-124, 16, 42, 22],
    ];
    for (let i = 0; i < 18; i++) {
      const c = centers[i % centers.length];
      this.birds.push({
        cx: c[0], cz: c[1], alt: c[2] + (i % 4) * 3.2, radius: c[3] + (i % 3) * 7,
        speed: 0.24 + (i % 5) * 0.05,
        phase: i * 1.17,
      });
    }
  }

  cycleLightingPreset() {
    this.presetIndex = (this.presetIndex + 1) % LIGHTING_PRESETS.length;
    return LIGHTING_PRESETS[this.presetIndex];
  }

  setLightingPreset(index) {
    this.presetIndex = ((index % LIGHTING_PRESETS.length) + LIGHTING_PRESETS.length) % LIGHTING_PRESETS.length;
    return LIGHTING_PRESETS[this.presetIndex];
  }

  getPreset() {
    return LIGHTING_PRESETS[this.presetIndex];
  }

  resize(width, height) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(width * dpr));
    const h = Math.max(1, Math.floor(height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  _drawShadowPass(state, preset) {
    const gl = this.gl;
    const { player, rover, quests, time } = state;
    const focusX = state.inVehicle ? rover.x : player.x;
    const focusY = state.inVehicle ? rover.y : player.y;
    const focusZ = state.inVehicle ? rover.z : player.z;

    // Snap shadow camera to texel grid to keep shadows rock-steady
    const orthoR = 115;
    const snap = (orthoR * 2) / this.shadowSize;
    const sx = Math.floor(focusX / snap) * snap;
    const sz = Math.floor(focusZ / snap) * snap;

    const lightEye = [
      sx + preset.sunDir[0] * 180,
      focusY + preset.sunDir[1] * 180,
      sz + preset.sunDir[2] * 180,
    ];
    const lightView = m4LookAt(lightEye, [sx, focusY, sz], [0, 1, 0]);
    const lightProj = m4Ortho(-orthoR, orthoR, -orthoR, orthoR, 20, 420);
    m4Multiply(lightProj, lightView, this.lightVP);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    gl.useProgram(this.pShadow);
    gl.uniformMatrix4fv(this.loc(this.pShadow, 'uLightVP'), false, this.lightVP);
    const uModel = this.loc(this.pShadow, 'uModel');

    // Terrain self-shadow
    gl.uniformMatrix4fv(uModel, false, m4Identity(this.tmpMat));
    gl.bindVertexArray(this.terrainVao);
    gl.drawElements(gl.TRIANGLES, this.terrainCount, gl.UNSIGNED_INT, 0);

    const drawShadowMesh = (mesh, mat) => {
      gl.uniformMatrix4fv(uModel, false, mat);
      gl.bindVertexArray(mesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    };

    // Rover & Character
    drawShadowMesh(this.mRoverChassis, m4FromBasis([rover.x, rover.y, rover.z], rover.right, rover.up, rover.forward, 1, 1, 1, this.tmpMat));
    if (!state.inVehicle) {
      drawShadowMesh(this.mCharBody, m4ComposeTRS(player.x, player.y, player.z, 0, player.yaw, 0, 1, 1, 1, this.tmpMat));
    }

    // Cottages & Landmarks
    for (const c of this.cottageMeshes) drawShadowMesh(c.mesh, c.model);
    drawShadowMesh(this.mBridge, this.mBridgeModel);
    drawShadowMesh(this.mAqueduct, this.mAqueductModel);
    drawShadowMesh(this.mRockArch, this.mRockArchModel);
    for (const b of quests.beacons) {
      const by = getTerrainHeight(b.x, b.z);
      const m = m4ComposeTRS(b.x, by, b.z, 0, b.spawnYaw, 0, 1, 1, 1, this.tmpMat);
      if (b.kind === 'belltower') drawShadowMesh(this.mBelltower, m);
      else if (b.kind === 'lighthouse') drawShadowMesh(this.mLighthouse, m);
      else if (b.kind === 'windmill_tower') drawShadowMesh(this.mWindmill, m);
      else if (b.kind === 'shrine') drawShadowMesh(this.mShrine, m);
      else if (b.kind === 'observatory') drawShadowMesh(this.mObservatory, m);
    }

    // Nearby trees cast crisp dappled shadows
    const cullR = 115;
    for (const p of this.pines) {
      if (Math.abs(p.x - sx) < cullR && Math.abs(p.z - sz) < cullR) {
        drawShadowMesh(this.mPines[p.v], p.model);
      }
    }
    for (const o of this.oaks) {
      if (Math.abs(o.x - sx) < cullR && Math.abs(o.z - sz) < cullR) {
        drawShadowMesh(this.mOaks[o.v], o.model);
      }
    }
    void time;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  _setLitCommon(prog, preset, camPos) {
    const gl = this.gl;
    gl.uniformMatrix4fv(this.loc(prog, 'uViewProj'), false, this.viewProj);
    gl.uniformMatrix4fv(this.loc(prog, 'uLightVP'), false, this.lightVP);
    gl.uniform3fv(this.loc(prog, 'uSunDir'), preset.sunDir);
    gl.uniform3fv(this.loc(prog, 'uSunColor'), preset.sunColor);
    gl.uniform3fv(this.loc(prog, 'uAmbientSky'), preset.ambientSky);
    gl.uniform3fv(this.loc(prog, 'uAmbientGround'), preset.ambientGround);
    gl.uniform3fv(this.loc(prog, 'uFogColor'), preset.fogColor);
    gl.uniform3fv(this.loc(prog, 'uCameraPos'), camPos);
    gl.uniform1f(this.loc(prog, 'uFogDensity'), preset.fogDensity);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniform1i(this.loc(prog, 'uShadowMap'), 0);
  }

  render(state) {
    const gl = this.gl;
    const preset = this.getPreset();
    const { camera, player, rover, quests, particles, time, inVehicle } = state;

    // Pass 1: directional shadow map
    this._drawShadowPass(state, preset);

    // Main camera setup
    const w = this.canvas.width;
    const h = this.canvas.height;
    const aspect = w / Math.max(1, h);
    const proj = m4Perspective((camera.fovDeg * Math.PI) / 180, aspect, 0.5, 920);
    const view = m4LookAt(camera.pos, camera.target, [0, 1, 0]);
    m4Multiply(proj, view, this.viewProj);

    gl.viewport(0, 0, w, h);
    gl.clearColor(preset.fogColor[0], preset.fogColor[1], preset.fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    // Pass 2: Terrain
    gl.useProgram(this.pTerrain);
    this._setLitCommon(this.pTerrain, preset, camera.pos);
    gl.bindVertexArray(this.terrainVao);
    gl.drawElements(gl.TRIANGLES, this.terrainCount, gl.UNSIGNED_INT, 0);

    // Pass 3: Lit world objects
    gl.useProgram(this.pLit);
    this._setLitCommon(this.pLit, preset, camera.pos);
    const uModel = this.loc(this.pLit, 'uModel');
    const uTint = this.loc(this.pLit, 'uColorTint');
    const uEmissive = this.loc(this.pLit, 'uEmissive');

    const drawMesh = (mesh, mat, tint = [1, 1, 1], emissive = [0, 0, 0]) => {
      gl.uniformMatrix4fv(uModel, false, mat);
      gl.uniform3fv(uTint, tint);
      gl.uniform3fv(uEmissive, emissive);
      gl.bindVertexArray(mesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    };

    // Static architecture
    for (const c of this.cottageMeshes) drawMesh(c.mesh, c.model);
    drawMesh(this.mBridge, this.mBridgeModel);
    drawMesh(this.mPier, this.mPierModel);
    drawMesh(this.mAqueduct, this.mAqueductModel);
    drawMesh(this.mRockArch, this.mRockArchModel);
    drawMesh(this.mRuinArch, this.mOverlookArch);

    // Moored bobbing sailboats
    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      const bob = Math.sin(time * 1.4 + i * 1.7) * 0.22;
      const roll = Math.cos(time * 1.1 + i * 1.3) * 0.06;
      drawMesh(this.mBoat, m4ComposeTRS(b.x, bob - 0.15, b.z, roll * 0.5, b.yaw, roll, b.scale, b.scale, b.scale, this.tmpMat));
    }

    // Extra scenic windmills with spinning sails
    for (let i = 0; i < this.extraWindmills.length; i++) {
      const wm = this.extraWindmills[i];
      drawMesh(this.mWindmill, m4ComposeTRS(wm.x, wm.y, wm.z, 0, wm.yaw, 0, wm.scale, wm.scale, wm.scale, this.tmpMat));
      const sx = wm.x + Math.sin(wm.yaw) * 3.55 * wm.scale;
      const sz = wm.z + Math.cos(wm.yaw) * 3.55 * wm.scale;
      drawMesh(this.mSails, m4ComposeTRS(sx, wm.y + 11.4 * wm.scale, sz, 0, wm.yaw, time * 0.72 + i * 1.2, wm.scale * 0.9, wm.scale * 0.9, wm.scale * 0.9, this.tmpMat));
    }

    // 5 Horizon Beacons
    for (const b of quests.beacons) {
      const by = getTerrainHeight(b.x, b.z);
      const em = b.lit ? [b.color[0] * 0.22, b.color[1] * 0.22, b.color[2] * 0.22] : [0, 0, 0];
      const baseM = m4ComposeTRS(b.x, by, b.z, 0, b.spawnYaw, 0, 1, 1, 1, this.tmpMat);
      if (b.kind === 'belltower') {
        drawMesh(this.mBelltower, baseM);
        if (b.lit) drawMesh(this.mRelic, m4ComposeTRS(b.x, by + 18.8 + Math.sin(time * 2) * 0.3, b.z, 0, time * 1.4, 0, 0.9, 0.9, 0.9, this.tmpMat), b.color, [b.color[0] * 0.8, b.color[1] * 0.8, b.color[2] * 0.8]);
      } else if (b.kind === 'lighthouse') {
        drawMesh(this.mLighthouse, baseM);
        // Glowing lantern beacon core
        drawMesh(this.mRelic, m4ComposeTRS(b.x, by + 23.1, b.z, 0, time * 1.6, 0, 1.3, 1.3, 1.3, this.tmpMat), [1.0, 0.92, 0.55], b.lit ? [0.95, 0.82, 0.35] : [0.35, 0.25, 0.1]);
      } else if (b.kind === 'windmill_tower') {
        drawMesh(this.mWindmill, baseM);
        const sx = b.x + Math.sin(b.spawnYaw) * 3.7;
        const sz = b.z + Math.cos(b.spawnYaw) * 3.7;
        drawMesh(this.mSails, m4ComposeTRS(sx, by + 11.4, sz, 0, b.spawnYaw, time * 0.85, 1.05, 1.05, 1.05, this.tmpMat));
      } else if (b.kind === 'shrine') {
        drawMesh(this.mShrine, baseM);
        drawMesh(this.mRelic, m4ComposeTRS(b.x, by + 7.2 + Math.sin(time * 2.1) * 0.55, b.z, 0, time * 1.1, 0, 1.85, 2.2, 1.85, this.tmpMat), b.color, b.lit ? em.map((v) => v * 3.5) : [0.32, 0.22, 0.06]);
      } else if (b.kind === 'observatory') {
        drawMesh(this.mObservatory, baseM);
        drawMesh(this.mRingOuter, m4ComposeTRS(b.x, by + 16.5, b.z, 0.35 + time * 0.3, time * 0.45, 0.2, 1, 1, 1, this.tmpMat), [1, 1, 1], em);
        drawMesh(this.mRingInner, m4ComposeTRS(b.x, by + 16.5, b.z, -0.4 + time * 0.5, -time * 0.38, 0.4, 1, 1, 1, this.tmpMat), [1, 1, 1], em);
      }
    }

    // Trees, boulders, grass tufts, lantern posts (frustum-friendly distance cull)
    const cx = camera.pos[0], cz = camera.pos[2];
    const farTree = 340 * 340;
    for (const p of this.pines) {
      const dx = p.x - cx, dz = p.z - cz;
      if (dx * dx + dz * dz < farTree) drawMesh(this.mPines[p.v], p.model);
    }
    for (const o of this.oaks) {
      const dx = o.x - cx, dz = o.z - cz;
      if (dx * dx + dz * dz < farTree) drawMesh(this.mOaks[o.v], o.model);
    }
    for (const r of this.rocks) {
      const dx = r.x - cx, dz = r.z - cz;
      if (dx * dx + dz * dz < farTree) drawMesh(this.mRocks[r.v], r.model);
    }
    for (const t of this.tufts) {
      const dx = t.x - cx, dz = t.z - cz;
      if (dx * dx + dz * dz < 140 * 140) drawMesh(this.mTuft, t.model);
    }
    const lanternGlow = this.presetIndex === 3 ? [0.85, 0.58, 0.18] : [0.35, 0.24, 0.08];
    for (const l of this.lanterns) {
      const dx = l.x - cx, dz = l.z - cz;
      if (dx * dx + dz * dz < 260 * 260) drawMesh(this.mLantern, l.model, [1, 1, 1], lanternGlow);
    }

    // Collectible Sun Relics
    for (const r of quests.relics) {
      if (r.collected) continue;
      const bob = Math.sin(time * 2.8 + r.x * 0.2) * 0.36;
      drawMesh(this.mRelic, m4ComposeTRS(r.x, r.y + bob, r.z, 0.2, time * 1.9, 0.15, 0.95, 1.15, 0.95, this.tmpMat), [1, 1, 1], [0.55, 0.40, 0.08]);
    }

    // Subtle animated route chevrons floating just above the road toward the active target
    const rPts = quests.routePoints;
    if (rPts.length > 2) {
      const playerPos = inVehicle ? rover : player;
      for (let i = 1; i < Math.min(rPts.length - 1, 14); i += 2) {
        const p = rPts[i];
        const next = rPts[Math.min(rPts.length - 1, i + 1)];
        const d = Math.hypot(p[0] - playerPos.x, p[1] - playerPos.z);
        if (d < 5 || d > 130) continue;
        const yaw = Math.atan2(next[0] - p[0], next[1] - p[1]);
        const py = getTerrainHeight(p[0], p[1]) + 0.38 + Math.sin(time * 3.5 - i * 0.6) * 0.12;
        const pulse = 0.72 + 0.28 * Math.sin(time * 4.2 - i * 0.8);
        drawMesh(this.mChevron, m4ComposeTRS(p[0], py, p[1], 0, yaw, 0, 1.15, 1.0, 1.25, this.tmpMat), [1, 1, 1], [0.75 * pulse, 0.56 * pulse, 0.12 * pulse]);
      }
    }

    // Wind-Skiff Dune Rover
    const roverBasis = m4FromBasis([rover.x, rover.y, rover.z], rover.right, rover.up, rover.forward, 1, 1, 1, this.tmpMat);
    drawMesh(this.mRoverChassis, roverBasis, [1, 1, 1], rover.boosting ? [0.15, 0.42, 0.48] : [0.05, 0.14, 0.18]);
    const wheelOffsets = [
      [-1.08, 0.62,  1.26, true],
      [ 1.08, 0.62,  1.26, true],
      [-1.08, 0.62, -1.24, false],
      [ 1.08, 0.62, -1.24, false],
    ];
    for (const [wx, wy, wz, isFront] of wheelOffsets) {
      const localM = m4ComposeTRS(wx, wy, wz, rover.wheelSpin, isFront ? rover.steerAngle : 0, 0, 1, 1, 1);
      const worldWheel = m4Multiply(roverBasis, localM);
      drawMesh(this.mRoverWheel, worldWheel);
    }

    // Character (either on foot with animated limbs/glider OR seated in the open cockpit of the rover!)
    if (inVehicle) {
      const seatLocal = m4ComposeTRS(0, 0.36, -0.06, 0, 0, 0, 0.88, 0.88, 0.88);
      drawMesh(this.mCharBody, m4Multiply(roverBasis, seatLocal));
      const scarfLocal = m4ComposeTRS(0, 1.38, -0.22, 0.12 + Math.sin(time * 12) * 0.18, Math.sin(time * 8) * 0.16, 0, 0.9, 0.9, 1.15);
      drawMesh(this.mCharScarf, m4Multiply(roverBasis, scarfLocal));
    } else {
      const bodyM = m4ComposeTRS(player.x, player.y, player.z, player.gliding ? 0.25 : 0, player.yaw, 0, 1, 1, 1);
      drawMesh(this.mCharBody, bodyM);
      const swing = player.grounded ? Math.sin(player.walkPhase) * Math.min(0.65, player.speed * 0.08) : 0.38;
      // Legs
      drawMesh(this.mCharLeg, m4Multiply(bodyM, m4ComposeTRS(-0.16, 0.72, 0, swing, 0, 0, 1, 1, 1)));
      drawMesh(this.mCharLeg, m4Multiply(bodyM, m4ComposeTRS( 0.16, 0.72, 0, -swing, 0, 0, 1, 1, 1)));
      // Arms
      const armX = player.gliding ? -1.45 : -swing * 0.85;
      drawMesh(this.mCharArm, m4Multiply(bodyM, m4ComposeTRS(-0.36, 1.34, 0, armX, 0, player.gliding ? -0.35 : 0, 1, 1, 1)));
      drawMesh(this.mCharArm, m4Multiply(bodyM, m4ComposeTRS( 0.36, 1.34, 0, armX, 0, player.gliding ?  0.35 : 0, 1, 1, 1)));
      // Flowing scarf
      const scarfFlap = Math.sin(player.scarfWave) * 0.16;
      drawMesh(this.mCharScarf, m4Multiply(bodyM, m4ComposeTRS(0, 1.38, -0.14, 0.08 + scarfFlap, Math.cos(player.scarfWave * 0.7) * 0.12, 0, 1, 1, 1 + Math.min(0.5, player.speed * 0.04))));
      // Deployable Sky-Glider canopy
      if (player.gliding) {
        drawMesh(this.mGlider, m4Multiply(bodyM, m4ComposeTRS(0, 2.38, 0.08, -0.08, 0, Math.sin(time * 2) * 0.04, 1, 1, 1)));
      }
    }

    // Circling coastal seagulls
    gl.disable(gl.CULL_FACE);
    for (const bird of this.birds) {
      const a = time * bird.speed + bird.phase;
      const bx = bird.cx + Math.cos(a) * bird.radius;
      const bz = bird.cz + Math.sin(a) * bird.radius;
      const by = bird.alt + Math.sin(time * 2.5 + bird.phase) * 1.4;
      const heading = Math.atan2(-Math.sin(a), Math.cos(a));
      const flap = Math.sin(time * 9.5 + bird.phase) * 0.35;
      drawMesh(this.mBird, m4ComposeTRS(bx, by, bz, flap * 0.2, heading, 0.18 + flap, 1.25, 1.0, 1.25, this.tmpMat));
    }
    gl.enable(gl.CULL_FACE);

    // Pass 4: Animated Coastal Water (alpha blended)
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(this.pWater);
    gl.uniformMatrix4fv(this.loc(this.pWater, 'uViewProj'), false, this.viewProj);
    gl.uniform3fv(this.loc(this.pWater, 'uCameraPos'), camera.pos);
    gl.uniform3fv(this.loc(this.pWater, 'uSunDir'), preset.sunDir);
    gl.uniform3fv(this.loc(this.pWater, 'uSunColor'), preset.sunColor);
    gl.uniform3fv(this.loc(this.pWater, 'uSkyHorizon'), preset.skyHorizon);
    gl.uniform3fv(this.loc(this.pWater, 'uSkyZenith'), preset.skyZenith);
    gl.uniform3fv(this.loc(this.pWater, 'uFogColor'), preset.fogColor);
    gl.uniform1f(this.loc(this.pWater, 'uFogDensity'), preset.fogDensity);
    gl.uniform1f(this.loc(this.pWater, 'uTime'), time);
    gl.bindVertexArray(this.waterVao);
    gl.drawElements(gl.TRIANGLES, this.waterCount, gl.UNSIGNED_INT, 0);

    // Pass 5: Sky dome (rendered with LEQUAL depth trick at far plane)
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    const viewNoTrans = new Float32Array(view);
    viewNoTrans[12] = 0; viewNoTrans[13] = 0; viewNoTrans[14] = 0;
    const skyVP = m4Multiply(proj, viewNoTrans);
    gl.useProgram(this.pSky);
    gl.uniformMatrix4fv(this.loc(this.pSky, 'uViewProjNoTrans'), false, skyVP);
    gl.uniform3fv(this.loc(this.pSky, 'uSunDir'), preset.sunDir);
    gl.uniform3fv(this.loc(this.pSky, 'uSkyZenith'), preset.skyZenith);
    gl.uniform3fv(this.loc(this.pSky, 'uSkyHorizon'), preset.skyHorizon);
    gl.uniform3fv(this.loc(this.pSky, 'uSunColor'), preset.sunColor);
    gl.uniform3fv(this.loc(this.pSky, 'uFogColor'), preset.fogColor);
    gl.uniform1f(this.loc(this.pSky, 'uTime'), time);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.CULL_FACE);

    // Pass 6: Glowing Beacon Sky-Pillars (additive atmospheric light shafts)
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.pBeam);
    gl.uniformMatrix4fv(this.loc(this.pBeam, 'uViewProj'), false, this.viewProj);
    gl.uniform3fv(this.loc(this.pBeam, 'uCameraPos'), camera.pos);
    gl.uniform1f(this.loc(this.pBeam, 'uTime'), time);
    gl.bindVertexArray(this.beamVao);

    const activeTarget = quests.activeTarget;
    for (const b of quests.beacons) {
      const by = getTerrainHeight(b.x, b.z) + 4.0;
      const isTarget = activeTarget && activeTarget.id === b.id;
      const radius = isTarget ? 2.8 : b.lit ? 1.85 : 1.35;
      const heightBeam = isTarget ? 115 : b.lit ? 88 : 55;
      const alpha = isTarget ? 0.56 : b.lit ? 0.36 : 0.24;
      const col = isTarget ? [1.0, 0.85, 0.34] : b.lit ? b.color : [1.0, 0.62, 0.25];
      gl.uniformMatrix4fv(this.loc(this.pBeam, 'uModel'), false, m4ComposeTRS(b.x, by, b.z, 0, 0, 0, radius, heightBeam, radius, this.tmpMat));
      gl.uniform3fv(this.loc(this.pBeam, 'uColor'), col);
      gl.uniform1f(this.loc(this.pBeam, 'uAlpha'), alpha);
      gl.drawArrays(gl.TRIANGLES, 0, this.beamCount);
    }

    // Pass 7: Dynamic GPU Particles (dust plumes, boost exhaust, beacon bursts, pollen)
    if (particles.activeCount > 0) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.pParticle);
      gl.uniformMatrix4fv(this.loc(this.pParticle, 'uViewProj'), false, this.viewProj);
      gl.uniform1f(this.loc(this.pParticle, 'uViewportHeight'), h);
      gl.bindVertexArray(this.particleVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pPosBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, particles.positions.subarray(0, particles.activeCount * 3));
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pSizeBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, particles.sizes.subarray(0, particles.activeCount));
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pColBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, particles.colors.subarray(0, particles.activeCount * 4));
      gl.drawArrays(gl.POINTS, 0, particles.activeCount);
    }

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }
}
