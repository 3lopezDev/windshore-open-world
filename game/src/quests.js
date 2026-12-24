// Quest progression: Horizon Beacons, Sun Relics, custom waypoints, discovery log, and route bearing.

import { dist2D } from './math.js';
import { BEACONS, RELICS, computeRoutePoints, getRegionName } from './worldData.js';

export class QuestManager {
  constructor() {
    this.beacons = BEACONS.map((b) => ({ ...b, lit: Boolean(b.initialLit) }));
    this.relics = RELICS.map((r) => ({ ...r, collected: false }));
    this.discoveredRegions = new Set(['Sunbreak Cove']);
    this.customWaypoint = null; // { x, z, name }
    this.score = this.beacons.filter((b) => b.lit).length * 200;
    this.banner = null; // { title, subtitle, timer }
    this.victoryShown = false;
    this.routePoints = [];
    this.activeTarget = null;
  }

  getLitCount() {
    return this.beacons.filter((b) => b.lit).length;
  }

  getRelicCount() {
    return this.relics.filter((r) => r.collected).length;
  }

  getActiveBeacon() {
    return this.beacons.find((b) => !b.lit) || null;
  }

  getActiveTarget() {
    if (this.customWaypoint) return this.customWaypoint;
    const b = this.getActiveBeacon();
    if (b) return { x: b.x, z: b.z, name: b.name, isBeacon: true, id: b.id, color: b.color };
    return null;
  }

  setCustomWaypoint(x, z, name = 'Custom Pin') {
    this.customWaypoint = { x, z, name, isCustom: true };
    this.showBanner('Waypoint Set', name, 2.0);
  }

  clearCustomWaypoint() {
    this.customWaypoint = null;
  }

  showBanner(title, subtitle, duration = 3.2) {
    this.banner = { title, subtitle, timer: duration, maxTimer: duration };
  }

  update(dt, px, py, pz, onBeaconLit, onRelicPickup) {
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }

    // Track region discovery
    const reg = getRegionName(px, pz);
    if (!this.discoveredRegions.has(reg)) {
      this.discoveredRegions.add(reg);
      this.score += 75;
      this.showBanner(reg, 'New Region Discovered  +75', 3.4);
    }

    // Auto-clear custom waypoint upon arrival
    if (this.customWaypoint && dist2D(px, pz, this.customWaypoint.x, this.customWaypoint.z) < 11) {
      this.customWaypoint = null;
      this.showBanner('Arrived at Waypoint', 'Route cleared', 2.2);
    }

    // Check Sun Relic pickup
    for (const r of this.relics) {
      if (r.collected) continue;
      if (dist2D(px, pz, r.x, r.z) < 4.2 && Math.abs(py + 1.1 - r.y) < 4.8) {
        r.collected = true;
        this.score += 100;
        this.showBanner('Sun Relic Found', `${r.label}  (${this.getRelicCount()}/${this.relics.length})  +100`, 3.0);
        if (onRelicPickup) onRelicPickup(r);
      }
    }

    // Refresh active target & route polyline along the road spline
    this.activeTarget = this.getActiveTarget();
    if (this.activeTarget) {
      this.routePoints = computeRoutePoints(px, pz, this.activeTarget.x, this.activeTarget.z);
    } else {
      this.routePoints = [];
    }

    // Find nearest interactable unlit beacon
    let nearbyBeacon = null;
    for (const b of this.beacons) {
      if (!b.lit && dist2D(px, pz, b.x, b.z) < b.radius + 4.5) {
        nearbyBeacon = b;
        break;
      }
    }
    return { nearbyBeacon, onBeaconLit };
  }

  igniteBeacon(beacon, onBeaconLit) {
    if (!beacon || beacon.lit) return false;
    beacon.lit = true;
    this.score += 250;
    const lit = this.getLitCount();
    this.showBanner(
      `${beacon.name} Restored`,
      lit === this.beacons.length
        ? 'All Horizon Beacons Lit!  +250'
        : `Beacon ${lit} of ${this.beacons.length}  ·  Fast Travel Unlocked  +250`,
      4.2
    );
    if (onBeaconLit) onBeaconLit(beacon);
    if (lit === this.beacons.length) {
      this.victoryShown = true;
    }
    return true;
  }

  getDistanceToTarget(px, pz) {
    if (!this.activeTarget) return null;
    return Math.round(dist2D(px, pz, this.activeTarget.x, this.activeTarget.z));
  }

  getBearingToTarget(px, pz) {
    if (!this.activeTarget) return 0;
    return Math.atan2(this.activeTarget.x - px, this.activeTarget.z - pz);
  }
}
