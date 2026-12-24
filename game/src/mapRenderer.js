// Crisp procedural cartography renderer matching the exact 3D world heightfield, biomes, coastlines, contours, and roads.

import { clamp, lerp } from './math.js';
import {
  ALL_ROADS,
  EXTRA_LANDMARKS,
  SEA_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_SIZE,
  getBiomeWeights,
  getTerrainHeight,
} from './worldData.js';

export class MapRenderer {
  constructor() {
    this.baseSize = 512;
    this.baseCanvas = document.createElement('canvas');
    this.baseCanvas.width = this.baseSize;
    this.baseCanvas.height = this.baseSize;
    this._bakeTerrainMap();
  }

  _bakeTerrainMap() {
    const ctx = this.baseCanvas.getContext('2d');
    const S = this.baseSize;
    const img = ctx.createImageData(S, S);
    const data = img.data;

    for (let py = 0; py < S; py++) {
      const z = -WORLD_HALF_SIZE + (py / (S - 1)) * WORLD_SIZE;
      for (let px = 0; px < S; px++) {
        const x = -WORLD_HALF_SIZE + (px / (S - 1)) * WORLD_SIZE;
        const h = getTerrainHeight(x, z);
        const hE = getTerrainHeight(x + 2.2, z);
        const hN = getTerrainHeight(x, z - 2.2);
        const shade = clamp((hE - h) * -0.11 + (hN - h) * 0.11, -0.22, 0.22);

        let r, g, b;
        if (h < SEA_LEVEL) {
          const depth = clamp(-h / 12, 0, 1);
          r = lerp(52, 22, depth);
          g = lerp(168, 66, depth);
          b = lerp(176, 108, depth);
          // Subtle shoreline foam ring
          if (h > -1.2) {
            r = lerp(r, 215, 0.42);
            g = lerp(g, 236, 0.42);
            b = lerp(b, 236, 0.42);
          }
        } else {
          const bw = getBiomeWeights(x, z);
          // Biome tint matching 3D terrain shader
          r = 94; g = 148; b = 76;
          r = lerp(r, 174, bw.meadow * 0.78);
          g = lerp(g, 162, bw.meadow * 0.78);
          b = lerp(b, 74, bw.meadow * 0.78);

          r = lerp(r, 198, bw.canyon * 0.88);
          g = lerp(g, 122, bw.canyon * 0.88);
          b = lerp(b, 78, bw.canyon * 0.88);

          r = lerp(r, 88, bw.highland * 0.65);
          g = lerp(g, 120, bw.highland * 0.65);
          b = lerp(b, 98, bw.highland * 0.65);

          // Sand beaches
          if (h < 2.2) {
            const st = clamp(h / 2.2, 0, 1);
            r = lerp(218, r, st);
            g = lerp(196, g, st);
            b = lerp(146, b, st);
          }

          // Alpine crest
          if (h > 31) {
            const at = clamp((h - 31) / 10, 0, 1);
            r = lerp(r, 228, at * 0.55);
            g = lerp(g, 232, at * 0.55);
            b = lerp(b, 238, at * 0.55);
          }

          // Topographic contour lines every 6m
          const contour = Math.abs(((h % 6) + 6) % 6 - 3);
          const contourLine = contour > 2.72 ? 0.14 : 0;
          r = clamp((r * (1 + shade)) * (1 - contourLine), 0, 255);
          g = clamp((g * (1 + shade)) * (1 - contourLine), 0, 255);
          b = clamp((b * (1 + shade)) * (1 - contourLine), 0, 255);
        }

        const idx = (py * S + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Draw nautical grid lines subtly
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const p = (i / 8) * S;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(S, p); ctx.stroke();
    }

    // Draw roads faithfully from spline data
    for (const road of ALL_ROADS) {
      ctx.beginPath();
      road.points.forEach((pt, i) => {
        const [mx, my] = this._w2b(pt[0], pt[1]);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      if (road.closed) ctx.closePath();
      ctx.strokeStyle = 'rgba(72, 54, 34, 0.55)';
      ctx.lineWidth = road.width * 0.95;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.strokeStyle = 'rgba(232, 206, 158, 0.92)';
      ctx.lineWidth = road.width * 0.56;
      ctx.stroke();
    }

    // Subtle bridge & aqueduct callouts
    const [bx, by] = this._w2b(76, 102);
    ctx.strokeStyle = '#6c4727';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(bx - 22, by); ctx.lineTo(bx + 22, by); ctx.stroke();

    const [ax, ay] = this._w2b(76, -72);
    ctx.strokeStyle = '#c88b55';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(ax, ay - 24); ctx.lineTo(ax, ay + 24); ctx.stroke();
  }

  _w2b(wx, wz) {
    return [
      ((wx + WORLD_HALF_SIZE) / WORLD_SIZE) * this.baseSize,
      ((wz + WORLD_HALF_SIZE) / WORLD_SIZE) * this.baseSize,
    ];
  }

  drawMinimap(ctx, size, state) {
    const { playerX, playerZ, headingYaw, roverX, roverZ, inVehicle, quests } = state;
    ctx.clearRect(0, 0, size, size);
    ctx.save();

    // Circular mask
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.5, size * 0.5 - 2, 0, Math.PI * 2);
    ctx.clip();

    // North-up zoomed window centered around player
    const zoomSpan = 210; // world units across minimap
    const scale = size / zoomSpan;
    const cx = size * 0.5;
    const cy = size * 0.5;

    const toScreen = (wx, wz) => [cx + (wx - playerX) * scale, cy + (wz - playerZ) * scale];

    ctx.fillStyle = '#18446b';
    ctx.fillRect(0, 0, size, size);

    const srcScale = this.baseSize / WORLD_SIZE;
    const drawW = WORLD_SIZE * scale;
    const ox = cx - (playerX + WORLD_HALF_SIZE) * scale;
    const oy = cy - (playerZ + WORLD_HALF_SIZE) * scale;
    ctx.drawImage(this.baseCanvas, 0, 0, this.baseSize, this.baseSize, ox, oy, drawW, drawW);
    void srcScale;

    // Active dashed golden route line
    if (quests.routePoints.length > 1) {
      ctx.save();
      ctx.beginPath();
      quests.routePoints.forEach((pt, i) => {
        const [sx, sy] = toScreen(pt[0], pt[1]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.strokeStyle = 'rgba(255, 214, 78, 0.96)';
      ctx.lineWidth = 3.2;
      ctx.setLineDash([6, 5]);
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Relics
    for (const r of quests.relics) {
      if (r.collected) continue;
      const [sx, sy] = toScreen(r.x, r.z);
      ctx.fillStyle = '#ffdc5e';
      ctx.strokeStyle = '#3d2808';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 4);
      ctx.lineTo(sx + 4, sy);
      ctx.lineTo(sx, sy + 4);
      ctx.lineTo(sx - 4, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Beacons
    const activeTarget = quests.activeTarget;
    for (const b of quests.beacons) {
      const [sx, sy] = toScreen(b.x, b.z);
      const isTarget = activeTarget && activeTarget.id === b.id;
      const clx = clamp(sx, 12, size - 12);
      const cly = clamp(sy, 12, size - 12);
      if (isTarget) {
        ctx.strokeStyle = 'rgba(255, 224, 96, 0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(clx, cly, 8.5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = b.lit ? '#57e3ea' : '#ff9838';
      ctx.strokeStyle = '#18222a';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(clx, cly, isTarget ? 5.5 : 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Rover pin when on foot
    if (!inVehicle) {
      const [rx, ry] = toScreen(roverX, roverZ);
      ctx.fillStyle = '#f29e38';
      ctx.strokeStyle = '#1a2026';
      ctx.lineWidth = 1.4;
      ctx.fillRect(rx - 4, ry - 3, 8, 6);
      ctx.strokeRect(rx - 4, ry - 3, 8, 6);
    }

    // Player heading chevron
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-headingYaw + Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#17222c';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Subtle North indicator pill
    ctx.fillStyle = '#f6d268';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', size * 0.5, 11);
  }

  drawWorldMap(ctx, width, height, state) {
    const { playerX, playerZ, headingYaw, roverX, roverZ, inVehicle, quests, hoveredBeaconId } = state;
    ctx.clearRect(0, 0, width, height);

    // Draw ocean backdrop & map frame fit
    const pad = 20;
    const mapSize = Math.min(width - pad * 2, height - pad * 2);
    const ox = (width - mapSize) * 0.5;
    const oy = (height - mapSize) * 0.5;
    const toScreen = (wx, wz) => [
      ox + ((wx + WORLD_HALF_SIZE) / WORLD_SIZE) * mapSize,
      oy + ((wz + WORLD_HALF_SIZE) / WORLD_SIZE) * mapSize,
    ];

    this.lastBounds = { ox, oy, mapSize };

    // Rounded parchment-slate map frame
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(ox, oy, mapSize, mapSize, 16);
    ctx.clip();
    ctx.drawImage(this.baseCanvas, 0, 0, this.baseSize, this.baseSize, ox, oy, mapSize, mapSize);

    // Subtle regional labels in warm cartography style
    ctx.font = 'italic 600 13px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 248, 224, 0.72)';
    const regions = [
      ['SUNBREAK COVE', 2, 130],
      ['BRAMBLEWIND RIDGE', -126, -24],
      ['OCHRE AQUEDUCT', 132, -48],
      ['HIGHSPIRE MESA', -6, -184],
      ['SALTWATCH HEADLAND', 140, 178],
    ];
    for (const [label, rx, rz] of regions) {
      const [sx, sy] = toScreen(rx, rz);
      ctx.fillText(label, sx, sy);
    }

    // Active dashed golden route line
    if (quests.routePoints.length > 1) {
      ctx.save();
      ctx.beginPath();
      quests.routePoints.forEach((pt, i) => {
        const [sx, sy] = toScreen(pt[0], pt[1]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.strokeStyle = 'rgba(28, 22, 10, 0.5)';
      ctx.lineWidth = 6.2;
      ctx.setLineDash([10, 7]);
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.strokeStyle = '#ffd95a';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.restore();
    }

    // Secondary landmark callouts
    ctx.font = '600 11px system-ui, sans-serif';
    for (const lm of EXTRA_LANDMARKS) {
      if (lm.kind === 'village') continue;
      const [sx, sy] = toScreen(lm.x, lm.z);
      ctx.fillStyle = 'rgba(24, 34, 42, 0.76)';
      ctx.beginPath(); ctx.arc(sx, sy, 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255, 250, 232, 0.9)';
      ctx.fillText(lm.name, sx, sy - 9);
    }

    // Sun Relics
    for (const r of quests.relics) {
      if (r.collected) continue;
      const [sx, sy] = toScreen(r.x, r.z);
      ctx.fillStyle = '#ffe05f';
      ctx.strokeStyle = '#402c08';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 5.5);
      ctx.lineTo(sx + 5.5, sy);
      ctx.lineTo(sx, sy + 5.5);
      ctx.lineTo(sx - 5.5, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Horizon Beacons
    const target = quests.activeTarget;
    for (const b of quests.beacons) {
      const [sx, sy] = toScreen(b.x, b.z);
      const isTarget = target && target.id === b.id;
      const hovered = hoveredBeaconId === b.id;
      if (isTarget || hovered) {
        ctx.strokeStyle = isTarget ? '#ffd95a' : '#8ef0f5';
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.arc(sx, sy, hovered ? 16 : 14, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = b.lit ? '#4be4ee' : '#ff9234';
      ctx.strokeStyle = '#141e26';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(sx, sy, 8.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      // Label pill
      ctx.font = '700 12px system-ui, sans-serif';
      const text = b.lit ? `${b.name} ★` : b.name;
      const tw = ctx.measureText(text).width + 14;
      const ly = b.id === 'lighthouse' ? sy + 20 : sy - 20;
      ctx.fillStyle = 'rgba(15, 24, 32, 0.84)';
      ctx.beginPath(); ctx.roundRect(sx - tw * 0.5, ly - 10, tw, 20, 6); ctx.fill();
      ctx.strokeStyle = b.lit ? 'rgba(87, 227, 234, 0.65)' : 'rgba(255, 198, 92, 0.72)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#fdf8eb';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, sx, ly + 0.5);
    }

    // Custom waypoint
    if (quests.customWaypoint) {
      const [wx, wy] = toScreen(quests.customWaypoint.x, quests.customWaypoint.z);
      ctx.strokeStyle = '#ffffff';
      ctx.fillStyle = '#f2604f';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(wx, wy, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Rover pin
    const [rx, ry] = toScreen(roverX, roverZ);
    if (!inVehicle) {
      ctx.fillStyle = '#f29e38';
      ctx.strokeStyle = '#18222a';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(rx - 7, ry - 5, 14, 10, 3); ctx.fill(); ctx.stroke();
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.fillStyle = '#ffdf9e';
      ctx.fillText('ROVER', rx, ry + 15);
    }

    // Player marker
    const [px, py] = toScreen(playerX, playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-headingYaw + Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#14202a';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 9);
    ctx.lineTo(0, 4);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Compass rose in top-right corner of map
    const rxRose = ox + mapSize - 42;
    const ryRose = oy + 42;
    ctx.save();
    ctx.translate(rxRose, ryRose);
    ctx.fillStyle = 'rgba(15, 24, 32, 0.72)';
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(246, 210, 104, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#f6d268';
    ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(4, -2); ctx.lineTo(-4, -2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath(); ctx.moveTo(0, 16); ctx.lineTo(4, 2); ctx.lineTo(-4, 2); ctx.closePath(); ctx.fill();
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.fillStyle = '#f6d268';
    ctx.fillText('N', 0, -20);
    ctx.restore();

    ctx.restore();

    // Crisp outer border
    ctx.strokeStyle = 'rgba(242, 206, 122, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(ox, oy, mapSize, mapSize, 16);
    ctx.stroke();
  }

  screenToWorld(clientX, clientY, rect) {
    if (!this.lastBounds) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const { ox, oy, mapSize } = this.lastBounds;
    if (x < ox || x > ox + mapSize || y < oy || y > oy + mapSize) return null;
    return {
      x: ((x - ox) / mapSize) * WORLD_SIZE - WORLD_HALF_SIZE,
      z: ((y - oy) / mapSize) * WORLD_SIZE - WORLD_HALF_SIZE,
    };
  }
}
