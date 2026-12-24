// Main entry module for Windshore: wires renderer, physics, audio, quest progression, maps, and HUD.

import { SoundEngine } from './audio.js';
import { CameraController } from './camera.js';
import { HudManager } from './hud.js';
import { InputController } from './input.js';
import { MapRenderer } from './mapRenderer.js';
import { dist2D } from './math.js';
import { ParticleSystem } from './particles.js';
import { PlayerController } from './player.js';
import { QuestManager } from './quests.js';
import { WorldRenderer } from './renderer.js';
import { applyShotPreset } from './shots.js';
import { RoverVehicle } from './vehicle.js';

const canvas = document.getElementById('game-canvas');
const minimapCanvas = document.getElementById('minimap-canvas');
const worldMapCanvas = document.getElementById('world-map-canvas');
const minimapCtx = minimapCanvas.getContext('2d');
const worldMapCtx = worldMapCanvas.getContext('2d');

const renderer = new WorldRenderer(canvas);
const audio = new SoundEngine();
const input = new InputController(canvas, () => audio.unlock());
const particles = new ParticleSystem(520);
const camera = new CameraController();
const quests = new QuestManager();
const mapRenderer = new MapRenderer();
const hud = new HudManager();

// Start player on Wayfarer Overlook Road facing Sunbreak Village, Lighthouse & Observatory
const player = new PlayerController(-22, 108, -2.55);
const rover = new RoverVehicle(-13.5, 102, -2.25);

let inVehicle = false;
let playing = false;
let mapOpen = false;
let victoryDismissed = false;
let hoveredBeaconId = null;
let elapsedTime = 0;

function setPlaying(val) {
  playing = val;
  hud.setPlaying(val);
  if (val) {
    camera.clearOverride();
    audio.unlock();
  }
}

function setMapOpen(val) {
  mapOpen = val;
  hud.setMapOpen(val);
  if (val) {
    if (document.pointerLockElement) document.exitPointerLock?.();
    resizeWorldMap();
  }
}

function setInVehicle(val) {
  inVehicle = val;
}

function resizeAll() {
  renderer.resize(window.innerWidth, window.innerHeight);
  if (mapOpen) resizeWorldMap();
}

function resizeWorldMap() {
  const rect = worldMapCanvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(320, Math.floor(rect.width * dpr));
  const h = Math.max(320, Math.floor(rect.height * dpr));
  if (worldMapCanvas.width !== w || worldMapCanvas.height !== h) {
    worldMapCanvas.width = w;
    worldMapCanvas.height = h;
  }
}

window.addEventListener('resize', resizeAll);
resizeAll();

// UI button wiring
document.getElementById('play-btn').addEventListener('click', () => {
  setPlaying(true);
});
document.getElementById('close-map-btn').addEventListener('click', () => {
  setMapOpen(false);
});
document.getElementById('btn-open-map').addEventListener('click', () => {
  setMapOpen(!mapOpen);
});
document.getElementById('btn-cycle-time').addEventListener('click', () => {
  const p = renderer.cycleLightingPreset();
  quests.showBanner(p.name, 'Time of Day Changed', 1.8);
});
document.getElementById('btn-toggle-audio').addEventListener('click', (e) => {
  audio.unlock();
  const muted = audio.toggleMute();
  e.currentTarget.textContent = muted ? '🔇' : '🔊';
});
document.getElementById('btn-keep-exploring').addEventListener('click', () => {
  victoryDismissed = true;
  hud.setVictory(false, 0, 0, 0);
});
document.getElementById('btn-restart').addEventListener('click', () => {
  window.location.reload();
});

// Minimap click opens full world map
minimapCanvas.addEventListener('click', () => {
  if (playing) setMapOpen(true);
});

// Interactive full world map: hover beacons, click lit beacon to Fast Travel, click ground to set route pin
worldMapCanvas.addEventListener('mousemove', (e) => {
  const rect = worldMapCanvas.getBoundingClientRect();
  const wp = mapRenderer.screenToWorld(e.clientX, e.clientY, rect);
  if (!wp) { hoveredBeaconId = null; return; }
  let hit = null;
  for (const b of quests.beacons) {
    if (dist2D(wp.x, wp.z, b.x, b.z) < 16) { hit = b.id; break; }
  }
  hoveredBeaconId = hit;
  worldMapCanvas.style.cursor = hit ? 'pointer' : 'crosshair';
});

worldMapCanvas.addEventListener('click', (e) => {
  const rect = worldMapCanvas.getBoundingClientRect();
  const wp = mapRenderer.screenToWorld(e.clientX, e.clientY, rect);
  if (!wp) return;

  for (const b of quests.beacons) {
    if (dist2D(wp.x, wp.z, b.x, b.z) < 16) {
      if (b.lit) {
        // Fast travel player (and bring rover nearby!)
        const tx = b.x + Math.sin(b.spawnYaw) * 9;
        const tz = b.z + Math.cos(b.spawnYaw) * 9;
        player.teleport(tx, tz, b.spawnYaw);
        rover.teleport(tx + 5, tz - 3, b.spawnYaw);
        audio.playMountToggle();
        quests.showBanner(`Fast Traveled`, b.name, 2.5);
        setMapOpen(false);
        return;
      } else {
        quests.setCustomWaypoint(b.x, b.z, b.name);
        return;
      }
    }
  }
  quests.setCustomWaypoint(wp.x, wp.z, `${Math.round(wp.x)}, ${Math.round(wp.z)}`);
});

// Apply deterministic screenshot preset if ?shot=... is present
const params = new URLSearchParams(window.location.search);
const shotMode = params.get('shot');
const isShot = applyShotPreset(shotMode, {
  player, rover, camera, quests, renderer, particles,
  setInVehicle, setMapOpen, setPlaying,
});

// Expose minimal read-only state hook for automated QA verification
window.__WINDSHORE__ = {
  getState: () => ({
    playing, mapOpen, inVehicle,
    player: { x: player.x, y: player.y, z: player.z, yaw: player.yaw, speed: player.speed, gliding: player.gliding },
    rover: { x: rover.x, y: rover.y, z: rover.z, yaw: rover.yaw, speed: rover.speed, boost: rover.boost },
    beaconsLit: quests.getLitCount(),
    relics: quests.getRelicCount(),
    score: quests.score,
    shotMode,
  }),
};

// Fixed-step-safe animation loop
let lastFrame = performance.now();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
  lastFrame = now;
  elapsedTime += dt;

  // Toggle shortcuts when actively playing
  if (playing && !isShot) {
    if (input.consume('KeyM')) setMapOpen(!mapOpen);
    if (input.consume('Escape') && mapOpen) setMapOpen(false);
    if (input.consume('KeyT')) {
      const p = renderer.cycleLightingPreset();
      quests.showBanner(p.name, 'Time of Day Changed', 1.8);
    }
    if (input.consume('KeyU')) {
      const muted = audio.toggleMute();
      document.getElementById('btn-toggle-audio').textContent = muted ? '🔇' : '🔊';
    }
    if (input.consume('KeyR') && !mapOpen) {
      camera.yaw = (inVehicle ? rover.yaw : player.yaw) + Math.PI;
      camera.pitch = 0.28;
    }
  }

  let nearbyBeacon = null;
  let canMount = false;

  if (!playing && !isShot) {
    // Gentle scenic camera orbit over the live sunlit island on the title screen
    const a = elapsedTime * 0.08 + 0.35;
    camera.setOverride(
      [Math.sin(a) * 118, 38 + Math.sin(elapsedTime * 0.22) * 4, Math.cos(a) * 118 + 20],
      [6, 12, -10],
      52
    );
    particles.emitAmbientPollen(0, 18, 60, dt);
    particles.update(dt);
  } else if (isShot) {
    // Keep simulation visually alive (waves, clouds, sails, particles) while holding exact shot framing
    quests.routePoints = quests.activeTarget
      ? quests.routePoints.length > 1 ? quests.routePoints : []
      : [];
    const { nearbyBeacon: nb } = quests.update(0, inVehicle ? rover.x : player.x, inVehicle ? rover.y : player.y, inVehicle ? rover.z : player.z);
    nearbyBeacon = nb;
    particles.update(dt * 0.35);
    if (shotMode === 'vehicle') {
      camera.update(dt, input, rover.x, rover.y, rover.z, rover.yaw, rover.speed, true, true);
    } else {
      camera.update(dt, input, player.x, player.y, player.z, player.yaw, player.speed, false, false);
    }
  } else if (!mapOpen) {
    const px = inVehicle ? rover.x : player.x;
    const py = inVehicle ? rover.y : player.y;
    const pz = inVehicle ? rover.z : player.z;
    canMount = !inVehicle && dist2D(player.x, player.z, rover.x, rover.z) < 5.5;

    // Update active player or Wind-Skiff rover
    if (inVehicle) {
      rover.update(dt, input, true, particles);
      player.x = rover.x; player.y = rover.y; player.z = rover.z; player.yaw = rover.yaw;
      if (input.consume('KeyF')) {
        inVehicle = false;
        const rx = Math.cos(rover.yaw), rz = -Math.sin(rover.yaw);
        player.teleport(rover.x - rx * 2.8, rover.z - rz * 2.8, rover.yaw);
        audio.playMountToggle();
      }
    } else {
      player.update(dt, input, camera.yaw, particles);
      rover.update(dt, input, false, particles);
      if (canMount && input.consume('KeyF')) {
        inVehicle = true;
        audio.playMountToggle();
      }
    }

    // Quest checks & Beacon / Relic interactions
    const q = quests.update(
      dt,
      inVehicle ? rover.x : player.x,
      inVehicle ? rover.y : player.y,
      inVehicle ? rover.z : player.z,
      null,
      (r) => {
        audio.playRelicPickup();
        particles.emitBeaconBurst(r.x, r.y, r.z, [1.0, 0.85, 0.3]);
      }
    );
    nearbyBeacon = q.nearbyBeacon;
    if (nearbyBeacon && input.consume('KeyE')) {
      quests.igniteBeacon(nearbyBeacon, (b) => {
        audio.playBeaconLit();
        particles.emitBeaconBurst(b.x, Math.max(player.y, rover.y) + 2, b.z, b.color);
      });
    }

    if (quests.victoryShown && !victoryDismissed) {
      hud.setVictory(true, quests.score, quests.getRelicCount(), quests.relics.length);
    }

    // Third-person camera update
    const anchorX = inVehicle ? rover.x : player.x;
    const anchorY = inVehicle ? rover.y : player.y;
    const anchorZ = inVehicle ? rover.z : player.z;
    camera.update(dt, input, anchorX, anchorY, anchorZ, inVehicle ? rover.yaw : player.yaw, inVehicle ? rover.speed : player.speed, inVehicle, rover.boosting);

    particles.emitAmbientPollen(px, py + 2, pz, dt);
    particles.update(dt);
    audio.update(dt, {
      inVehicle,
      speed: inVehicle ? rover.speed : player.speed,
      boosting: rover.boosting,
      gliding: player.gliding,
      sprinting: player.sprinting,
      grounded: player.grounded,
      height: py,
    });
  } else {
    particles.update(dt * 0.2);
  }

  // Render 3D world
  const renderState = {
    camera,
    player,
    rover,
    quests,
    particles,
    time: elapsedTime,
    inVehicle,
    mapOpen,
    nearbyBeacon,
    canMount,
    lightingName: renderer.getPreset().name,
  };
  renderer.render(renderState);

  // Render 2D Minimap & World Map overlays
  if (playing) {
    const px = inVehicle ? rover.x : player.x;
    const pz = inVehicle ? rover.z : player.z;
    const headingYaw = inVehicle ? rover.yaw : player.yaw;
    const mapState = {
      playerX: px, playerZ: pz, headingYaw,
      roverX: rover.x, roverZ: rover.z, inVehicle,
      quests, hoveredBeaconId,
    };
    mapRenderer.drawMinimap(minimapCtx, minimapCanvas.width, mapState);
    if (mapOpen) {
      mapRenderer.drawWorldMap(worldMapCtx, worldMapCanvas.width, worldMapCanvas.height, mapState);
    }
    hud.update(renderState, renderer.viewProj, window.innerWidth, window.innerHeight);
  }

  input.endFrame();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
