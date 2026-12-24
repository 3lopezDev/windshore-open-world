// Custom WebGL2 GLSL shaders for Windshore:
// sky dome, biome-splatted terrain with PCF shadows, animated coastal water,
// stylized cel-lit entities, glowing emissive beacons, and soft particles.

export const SHADOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uLightVP;
uniform mat4 uModel;
void main() {
  gl_Position = uLightVP * uModel * vec4(aPos, 1.0);
}`;

export const SHADOW_FS = `#version 300 es
precision mediump float;
void main() {}`;

export const SKY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProjNoTrans;
out vec3 vDir;
void main() {
  vDir = aPos;
  vec4 p = uViewProjNoTrans * vec4(aPos, 1.0);
  gl_Position = p.xyww;
}`;

export const SKY_FS = `#version 300 es
precision highp float;
in vec3 vDir;
uniform vec3 uSunDir;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uTime;
out vec4 outColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.04;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uSkyHorizon, uSkyZenith, pow(h, 0.62));

  // Warm Mie horizon glow around sun direction
  float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * pow(sunAmt, 6.0) * 0.34 * (1.0 - h * 0.5);
  col += uSunColor * pow(sunAmt, 96.0) * 0.85;
  float disk = smoothstep(0.9982, 0.9994, sunAmt);
  col = mix(col, vec3(1.0, 0.97, 0.88) * 1.4, disk);

  // Painterly drifting cloud puffs
  if (d.y > 0.03) {
    vec2 uv = d.xz / (d.y + 0.19) * 1.35 + vec2(uTime * 0.009, uTime * 0.003);
    float c1 = fbm(uv * 1.6);
    float c2 = fbm(uv * 3.1 - vec2(uTime * 0.006, 0.0));
    float cloud = smoothstep(0.46, 0.72, c1 * 0.72 + c2 * 0.35);
    cloud *= smoothstep(0.03, 0.22, d.y);
    float cloudShade = smoothstep(0.42, 0.78, fbm(uv * 1.6 + normalize(uSunDir).xz * 0.12));
    vec3 litCloud = mix(vec3(0.96, 0.94, 0.92), uSunColor * 1.12, 0.35);
    vec3 darkCloud = mix(uSkyHorizon, vec3(0.58, 0.68, 0.80), 0.52);
    vec3 cloudCol = mix(darkCloud, litCloud, 0.45 + 0.55 * (1.0 - cloudShade) + sunAmt * 0.25);
    col = mix(col, cloudCol, cloud * 0.78);
  }

  // Horizon blend for seamless fog
  float below = smoothstep(0.08, -0.06, d.y);
  col = mix(col, uFogColor, below * 0.92);

  outColor = vec4(col, 1.0);
}`;

export const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aBiome; // x=roadMask, y=canyon, z=meadow, w=highland

uniform mat4 uViewProj;
uniform mat4 uLightVP;

out vec3 vWorldPos;
out vec3 vNormal;
out vec4 vBiome;
out vec4 vLightPos;

void main() {
  vWorldPos = aPos;
  vNormal = normalize(aNormal);
  vBiome = aBiome;
  vLightPos = uLightVP * vec4(aPos, 1.0);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

export const TERRAIN_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec4 vBiome;
in vec4 vLightPos;

uniform sampler2D uShadowMap;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform vec3 uFogColor;
uniform vec3 uCameraPos;
uniform float uFogDensity;

out vec4 outColor;

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float computeShadow(vec4 lightPos, float ndl) {
  vec3 proj = lightPos.xyz / lightPos.w;
  proj = proj * 0.5 + 0.5;
  if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) return 1.0;
  float bias = max(0.0028 * (1.0 - ndl), 0.0008);
  vec2 texel = vec2(1.0 / 2048.0);
  float shadow = 0.0;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      float pcf = texture(uShadowMap, proj.xy + vec2(x, y) * texel * 1.4).r;
      shadow += (proj.z - bias > pcf) ? 0.35 : 1.0;
    }
  }
  return shadow / 9.0;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCameraPos - vWorldPos);
  float h = vWorldPos.y;
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float roadMask = vBiome.x;
  float canyon = vBiome.y;
  float meadow = vBiome.z;
  float highland = vBiome.w;

  // Painterly world-space surface variation
  float n1 = valueNoise(vWorldPos.xz * 0.09);
  float n2 = valueNoise(vWorldPos.xz * 0.34);
  float grain = (n1 * 0.6 + n2 * 0.4 - 0.5) * 0.14;

  // Base biome palette (vivid, readable, cohesive indie tones)
  vec3 sandCol = vec3(0.84, 0.75, 0.56);
  vec3 wetSandCol = vec3(0.60, 0.52, 0.38);
  vec3 lushGrass = vec3(0.35, 0.56, 0.27);
  vec3 goldGrass = vec3(0.66, 0.62, 0.26);
  vec3 canyonSoil = vec3(0.76, 0.46, 0.27);
  vec3 highlandGrass = vec3(0.31, 0.47, 0.35);
  vec3 cliffSlate = vec3(0.46, 0.45, 0.44);
  vec3 cliffOchre = vec3(0.62, 0.35, 0.22);
  vec3 snowCap = vec3(0.90, 0.92, 0.95);
  vec3 roadCol = vec3(0.76, 0.64, 0.47);
  vec3 roadTrim = vec3(0.60, 0.50, 0.37);

  vec3 grass = mix(lushGrass, goldGrass, meadow * 0.85);
  grass = mix(grass, canyonSoil, canyon * 0.9);
  grass = mix(grass, highlandGrass, highland * 0.7);
  grass += grain * 0.55;

  // Elevation bands
  vec3 albedo = mix(wetSandCol, sandCol, smoothstep(-0.8, 1.3, h));
  albedo = mix(albedo, grass, smoothstep(1.3, 4.2, h));

  // Stratified cliff rocks on steep slopes
  float strata = sin(h * 1.45 + n1 * 2.2) * 0.06;
  vec3 rockCol = mix(cliffSlate, cliffOchre, canyon * 0.85) + strata;
  float rockMask = smoothstep(0.18, 0.44, slope);
  albedo = mix(albedo, rockCol, rockMask);

  // Alpine rock & frost near observatory peak
  float peakMask = smoothstep(32.5, 42.0, h) * (1.0 - rockMask * 0.4);
  albedo = mix(albedo, snowCap, peakMask * 0.52);

  // Carved road surface with subtle cobblestone pattern
  float cobble = valueNoise(vWorldPos.xz * 1.25);
  vec3 finalRoad = mix(roadTrim, roadCol, smoothstep(0.25, 0.75, cobble) * 0.6 + 0.4);
  float edgeWear = smoothstep(0.1, 0.55, roadMask) * (1.0 - smoothstep(0.55, 0.9, roadMask));
  finalRoad = mix(finalRoad, roadTrim, edgeWear * 0.55);
  albedo = mix(albedo, finalRoad, smoothstep(0.2, 0.72, roadMask));

  // Stylized warm lighting with soft cel wrap + hemisphere ambient
  float ndl = dot(N, L);
  float diffWrap = smoothstep(-0.22, 0.85, ndl);
  float shadow = computeShadow(vLightPos, max(ndl, 0.0));
  vec3 hemi = mix(uAmbientGround, uAmbientSky, N.y * 0.5 + 0.5);
  vec3 rim = uSunColor * pow(1.0 - max(dot(N, V), 0.0), 3.0) * max(dot(-L, V), 0.15) * 0.18;

  vec3 color = albedo * (hemi + uSunColor * diffWrap * shadow * 0.98) + rim * 0.35;

  // Crisp subtle shoreline darkening
  float shoreWet = smoothstep(0.9, -0.4, h);
  color *= mix(1.0, 0.76, shoreWet * 0.65);

  // Aerial perspective distance fog
  float dist = length(vWorldPos - uCameraPos);
  float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, 1.38));
  float sunScatter = pow(max(dot(normalize(vWorldPos - uCameraPos), L), 0.0), 5.0);
  vec3 fogTint = mix(uFogColor, uSunColor * 0.98, sunScatter * 0.28);
  color = mix(color, fogTint, clamp(fogAmt, 0.0, 0.92));

  outColor = vec4(color, 1.0);
}`;

export const WATER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aDepth;
uniform mat4 uViewProj;
uniform float uTime;
out vec3 vWorldPos;
out float vDepth;
void main() {
  float wave = sin(aPos.x * 0.14 + uTime * 1.4) * 0.14 + cos(aPos.z * 0.11 - uTime * 1.1) * 0.12;
  vec3 wp = vec3(aPos.x, aPos.y + wave * smoothstep(0.0, 3.0, aDepth), aPos.z);
  vWorldPos = wp;
  vDepth = aDepth;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const WATER_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in float vDepth;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyZenith;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
out vec4 outColor;

void main() {
  vec2 p = vWorldPos.xz;
  float w1 = sin(p.x * 0.24 + uTime * 1.6 + p.y * 0.12);
  float w2 = cos(p.y * 0.28 - uTime * 1.3 + p.x * 0.08);
  float w3 = sin((p.x - p.y) * 0.42 + uTime * 2.2);
  vec3 N = normalize(vec3((w1 + w3 * 0.4) * 0.08, 1.0, (w2 - w3 * 0.4) * 0.08));

  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 R = reflect(-V, N);

  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
  vec3 shallowCol = vec3(0.18, 0.72, 0.74);
  vec3 deepCol = vec3(0.06, 0.28, 0.48);
  vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(R.y, 0.0, 1.0));

  float depthT = smoothstep(0.2, 8.5, vDepth);
  vec3 waterCol = mix(shallowCol, deepCol, depthT);
  waterCol = mix(waterCol, skyRefl, clamp(fresnel * 0.72 + 0.08, 0.0, 0.85));

  // Crisp shoreline foam rings
  float foamLine = sin(vDepth * 3.8 - uTime * 2.4 + w1 * 1.1) * 0.5 + 0.5;
  float shoreFoam = (1.0 - smoothstep(0.05, 1.45, vDepth)) * (0.65 + 0.35 * foamLine);
  float crestFoam = smoothstep(0.75, 1.0, w1 * w2) * 0.14 * smoothstep(2.0, 6.0, vDepth);
  waterCol = mix(waterCol, vec3(0.95, 0.98, 1.0), clamp(shoreFoam * 0.78 + crestFoam, 0.0, 0.86));

  // Sun specular shimmer
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 110.0);
  waterCol += uSunColor * spec * 1.35;

  // Distance fog
  float dist = length(vWorldPos - uCameraPos);
  float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, 1.38));
  waterCol = mix(waterCol, uFogColor, clamp(fogAmt, 0.0, 0.92));

  float alpha = mix(0.68, 0.96, smoothstep(0.0, 2.2, vDepth));
  outColor = vec4(waterCol, alpha);
}`;

export const LIT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat4 uLightVP;
uniform vec3 uColorTint;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out vec4 vLightPos;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vColor = aColor * uColorTint;
  vLightPos = uLightVP * wp;
  gl_Position = uViewProj * wp;
}`;

export const LIT_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in vec4 vLightPos;

uniform sampler2D uShadowMap;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform vec3 uFogColor;
uniform vec3 uCameraPos;
uniform float uFogDensity;
uniform vec3 uEmissive;

out vec4 outColor;

float computeShadow(vec4 lightPos, float ndl) {
  vec3 proj = lightPos.xyz / lightPos.w;
  proj = proj * 0.5 + 0.5;
  if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) return 1.0;
  float bias = max(0.0025 * (1.0 - ndl), 0.0007);
  float pcf = texture(uShadowMap, proj.xy).r;
  return (proj.z - bias > pcf) ? 0.42 : 1.0;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCameraPos - vWorldPos);

  float ndl = dot(N, L);
  // Subtle stylized two-tone soft cel lighting
  float diff = mix(smoothstep(-0.18, 0.78, ndl), smoothstep(0.02, 0.36, ndl), 0.25);
  float shadow = computeShadow(vLightPos, max(ndl, 0.0));
  vec3 hemi = mix(uAmbientGround, uAmbientSky, N.y * 0.5 + 0.5);

  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 36.0) * 0.22 * shadow;
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.2) * 0.24;

  vec3 col = vColor * (hemi + uSunColor * diff * shadow * 0.96) + uSunColor * (spec + rim * 0.55) + uEmissive;

  float dist = length(vWorldPos - uCameraPos);
  float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, 1.38));
  float sunScatter = pow(max(dot(normalize(vWorldPos - uCameraPos), L), 0.0), 5.0);
  vec3 fogTint = mix(uFogColor, uSunColor * 0.98, sunScatter * 0.24);
  col = mix(col, fogTint, clamp(fogAmt, 0.0, 0.92));

  outColor = vec4(col, 1.0);
}`;

export const BEAM_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
uniform mat4 uViewProj;
uniform mat4 uModel;
out vec3 vNormal;
out vec3 vWorldPos;
out float vHeight;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vHeight = clamp(aPos.y, 0.0, 1.0);
  gl_Position = uViewProj * wp;
}`;

export const BEAM_FS = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorldPos;
in float vHeight;
uniform vec3 uColor;
uniform vec3 uCameraPos;
uniform float uAlpha;
uniform float uTime;
out vec4 outColor;
void main() {
  vec3 V = normalize(uCameraPos - vWorldPos);
  float edge = pow(abs(dot(normalize(vNormal), V)), 1.3);
  float pulse = 0.78 + 0.22 * sin(vHeight * 14.0 - uTime * 3.8);
  float fade = (1.0 - smoothstep(0.0, 1.0, vHeight)) * smoothstep(0.0, 0.04, vHeight);
  outColor = vec4(uColor * (1.05 + 0.3 * edge), uAlpha * edge * fade * pulse);
}`;

export const PARTICLE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aSize;
layout(location = 2) in vec4 aColor;
uniform mat4 uViewProj;
uniform float uViewportHeight;
out vec4 vColor;
void main() {
  vec4 p = uViewProj * vec4(aPos, 1.0);
  gl_Position = p;
  float dist = max(p.w, 1.0);
  gl_PointSize = clamp(aSize * uViewportHeight * 0.52 / dist, 1.5, 96.0);
  vColor = aColor;
}`;

export const PARTICLE_FS = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = dot(c, c);
  if (r > 1.0) discard;
  float soft = pow(1.0 - r, 1.65);
  outColor = vec4(vColor.rgb, vColor.a * soft);
}`;
