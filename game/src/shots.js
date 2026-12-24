// Deterministic screenshot setup hooks (?shot=cover|vehicle|foot|map).
// Every screenshot is a real live WebGL2 render of the game's actual code and simulation state.

import { getGroundHeight, getTerrainHeight } from './worldData.js';

export function applyShotPreset(shotName, ctx) {
  const { player, rover, camera, quests, renderer, particles, setInVehicle, setMapOpen, setPlaying } = ctx;
  if (!shotName) return false;

  setPlaying(true);
  setMapOpen(false);
  quests.banner = null;

  if (shotName === 'cover' || shotName === 'start' || shotName === 'vista') {
    // Hero vista on Wayfarer Overlook Road: character + Wind-Skiff rover in foreground,
    // Sunbreak Village, Saltwatch Lighthouse, Grand Aqueduct & Celestial Observatory across the horizon!
    renderer.setLightingPreset(0); // Golden Hour
    // Show partial quest progress so the map & HUD communicate progression cleanly
    quests.beacons.forEach((b) => { b.lit = b.id === 'harbor' || b.id === 'windmill'; });
    quests.score = 600;
    quests.relics.slice(0, 4).forEach((r) => { r.collected = true; });
    quests.activeTarget = quests.getActiveTarget();

    setInVehicle(false);
    player.teleport(-22, 108, -2.55); // facing NE across harbor, bridge, lighthouse & observatory
    player.walkPhase = 0.7;
    rover.teleport(-13.5, 102, -2.25);

    const py = getGroundHeight(player.x, player.z);
    camera.setOverride([-32.5, py + 7.2, 121.0], [16, 12, 32], 54);
    particles.emitAmbientPollen(player.x, py + 3, player.z, 1.5);
    return true;
  }

  if (shotName === 'vehicle' || shotName === 'drive') {
    // High-speed Wind-Skiff Rover crossing Saltwatch Bridge toward the towering red-and-white Lighthouse!
    renderer.setLightingPreset(0); // Golden Hour
    quests.beacons.forEach((b) => { b.lit = b.id === 'harbor'; });
    quests.score = 350;
    quests.relics.slice(0, 2).forEach((r) => { r.collected = true; });

    setInVehicle(true);
    rover.teleport(76, 102, 1.48); // crossing east along Saltwatch Bridge!
    rover.speed = 27.5;
    rover.boosting = true;
    rover.boost = 0.72;
    rover.wheelSpin = 4.2;

    const ry = rover.y;
    // Emit crisp real dust & boost plume particles behind the rover
    const fx = Math.sin(rover.yaw), fz = Math.cos(rover.yaw);
    for (let i = 0; i < 20; i++) {
      particles.emitDustBurst(rover.x - fx * (2.2 + i * 0.55), ry + 0.2, rover.z - fz * (2.2 + i * 0.55), 2, 0.9, 2.2);
    }
    particles.emitBoostFlame(rover.x - fx * 2.1, ry + 0.78, rover.z - fz * 2.1 - 0.5, fx, fz);
    particles.emitBoostFlame(rover.x - fx * 2.1, ry + 0.78, rover.z - fz * 2.1 + 0.5, fx, fz);

    camera.setOverride([61.5, ry + 6.4, 109.5], [108, ry + 5.5, 104], 58);
    return true;
  }

  if (shotName === 'foot' || shotName === 'shrine' || shotName === 'play') {
    // On-foot Wayfarer standing at Sunarch Shrine beneath the towering Grand Aqueduct arches!
    renderer.setLightingPreset(2); // Amber Sunset for dramatic variety in the bottom row
    quests.beacons.forEach((b) => { b.lit = b.id === 'harbor' || b.id === 'lighthouse'; });
    quests.score = 750;
    quests.relics.slice(0, 5).forEach((r) => { r.collected = true; });

    setInVehicle(false);
    player.teleport(112, -83, 1.25);
    rover.teleport(103, -76, 1.65);

    const sy = getTerrainHeight(118, -86);
    camera.setOverride([101.5, sy + 5.8, -73.0], [118, sy + 7.5, -86], 54);
    particles.emitBeaconBurst(118, sy + 3, -86, [1.0, 0.78, 0.24]);
    return true;
  }

  if (shotName === 'map') {
    // Live world behind full-screen interactive Cartography Map showing exact terrain, roads, route & landmarks!
    renderer.setLightingPreset(1); // Morning Breeze
    quests.beacons.forEach((b) => { b.lit = b.id === 'harbor' || b.id === 'lighthouse'; });
    quests.score = 750;
    quests.relics.slice(0, 5).forEach((r) => { r.collected = true; });
    quests.discoveredRegions.add('Saltwatch Headland');
    quests.discoveredRegions.add('Bramblewind Ridge');

    setInVehicle(false);
    player.teleport(18, 80, -2.5);
    rover.teleport(28, 86, -2.0);
    camera.setOverride([-35, 48, 130], [10, 12, 0], 56);
    setMapOpen(true);
    return true;
  }

  return false;
}
