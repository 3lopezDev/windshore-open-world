// Diegetic HUD updater: compass bar, quest tracker, 3D objective pin, speed/stamina gauges, prompts, and banners.

import { angleDiff, projectPointToScreen } from './math.js';
import { getRegionName, getTerrainHeight } from './worldData.js';

export class HudManager {
  constructor() {
    this.elTitle = document.getElementById('title-overlay');
    this.elHud = document.getElementById('hud-root');
    this.elCompassTrack = document.getElementById('compass-track');
    this.elQuestTitle = document.getElementById('quest-title');
    this.elQuestSub = document.getElementById('quest-sub');
    this.elQuestProgress = document.getElementById('quest-progress');
    this.elRegion = document.getElementById('hud-region');
    this.elRelics = document.getElementById('hud-relics');
    this.elScore = document.getElementById('hud-score');
    this.elSpeed = document.getElementById('speed-value');
    this.elSpeedUnit = document.getElementById('speed-unit');
    this.elGaugeLabel = document.getElementById('gauge-label');
    this.elGaugeFill = document.getElementById('gauge-fill');
    this.elModeBadge = document.getElementById('mode-badge');
    this.elPrompt = document.getElementById('context-prompt');
    this.elBanner = document.getElementById('discovery-banner');
    this.elBannerTitle = document.getElementById('banner-title');
    this.elBannerSub = document.getElementById('banner-sub');
    this.elObjMarker = document.getElementById('world-objective-pin');
    this.elObjDist = document.getElementById('world-objective-dist');
    this.elMapOverlay = document.getElementById('map-overlay');
    this.elMapStats = document.getElementById('map-stats');
    this.elVictory = document.getElementById('victory-overlay');
    this.elVictoryScore = document.getElementById('victory-score');
    this.elTimeLabel = document.getElementById('time-label');
    this.compassTicks = [];
    this._initCompassTicks();
  }

  _initCompassTicks() {
    const dirs = [
      { label: 'N', angle: Math.PI, cls: 'cardinal major' },
      { label: 'NE', angle: Math.PI * 0.75, cls: 'cardinal' },
      { label: 'E', angle: Math.PI * 0.5, cls: 'cardinal major' },
      { label: 'SE', angle: Math.PI * 0.25, cls: 'cardinal' },
      { label: 'S', angle: 0, cls: 'cardinal major' },
      { label: 'SW', angle: -Math.PI * 0.25, cls: 'cardinal' },
      { label: 'W', angle: -Math.PI * 0.5, cls: 'cardinal major' },
      { label: 'NW', angle: -Math.PI * 0.75, cls: 'cardinal' },
    ];
    this.compassTicks = dirs.map((d) => {
      const el = document.createElement('span');
      el.className = `compass-tick ${d.cls}`;
      el.textContent = d.label;
      this.elCompassTrack.appendChild(el);
      return { el, angle: d.angle };
    });

    this.elCompassTarget = document.createElement('span');
    this.elCompassTarget.className = 'compass-marker';
    this.elCompassTarget.textContent = '◆';
    this.elCompassTrack.appendChild(this.elCompassTarget);
  }

  setPlaying(playing) {
    this.elTitle.classList.toggle('hidden', playing);
    this.elHud.classList.toggle('hidden', !playing);
  }

  setMapOpen(open) {
    this.elMapOverlay.classList.toggle('hidden', !open);
  }

  setVictory(open, score, relics, totalRelics) {
    this.elVictory.classList.toggle('hidden', !open);
    if (open) {
      this.elVictoryScore.textContent = `Score ${score}  ·  Relics ${relics}/${totalRelics}`;
    }
  }

  update(state, viewProj, width, height) {
    const { player, rover, inVehicle, quests, camera, nearbyBeacon, canMount, lightingName } = state;
    const px = inVehicle ? rover.x : player.x;
    const pz = inVehicle ? rover.z : player.z;
    const camBearing = Math.atan2(camera.target[0] - camera.pos[0], camera.target[2] - camera.pos[2]);

    // Compass ticks mapped linearly over +-95 deg
    const halfSpan = 1.65;
    for (const tick of this.compassTicks) {
      const diff = angleDiff(camBearing, tick.angle);
      const pct = 50 + (diff / halfSpan) * 50;
      const visible = Math.abs(diff) < halfSpan;
      tick.el.style.opacity = visible ? String(Math.max(0.18, 1 - Math.abs(diff) / halfSpan)) : '0';
      tick.el.style.left = `${pct}%`;
    }

    // Active objective icon on compass
    const target = quests.activeTarget;
    if (target) {
      const bearing = quests.getBearingToTarget(px, pz);
      const diff = angleDiff(camBearing, bearing);
      const clampedPct = Math.max(4, Math.min(96, 50 + (diff / halfSpan) * 50));
      this.elCompassTarget.style.left = `${clampedPct}%`;
      this.elCompassTarget.style.opacity = '1';
      const dist = quests.getDistanceToTarget(px, pz);
      this.elQuestTitle.textContent = target.isCustom ? `Waypoint: ${target.name}` : `Restore ${target.name}`;
      this.elQuestSub.textContent = `${dist}m away · Follow the golden route`;
    } else {
      this.elCompassTarget.style.opacity = '0';
      this.elQuestTitle.textContent = 'All Horizon Beacons Lit';
      this.elQuestSub.textContent = 'Explore freely · Find remaining Sun Relics';
    }

    const lit = quests.getLitCount();
    this.elQuestProgress.textContent = `${lit} / ${quests.beacons.length} Beacons`;
    this.elRegion.textContent = getRegionName(px, pz);
    this.elRelics.textContent = `${quests.getRelicCount()} / ${quests.relics.length}`;
    this.elScore.textContent = `${quests.score}`;
    this.elTimeLabel.textContent = lightingName;

    // Mode, speed & boost/stamina bar
    if (inVehicle) {
      const kmh = Math.round(Math.abs(rover.speed) * 2.8);
      this.elSpeed.textContent = String(kmh);
      this.elSpeedUnit.textContent = 'km/h';
      this.elModeBadge.textContent = rover.boosting ? 'WIND-SKIFF · BOOST' : 'WIND-SKIFF ROVER';
      this.elModeBadge.classList.toggle('vehicle', true);
      this.elGaugeLabel.textContent = 'BOOST';
      this.elGaugeFill.style.width = `${Math.round(rover.boost * 100)}%`;
      this.elGaugeFill.classList.toggle('boost', true);
    } else {
      const kmh = Math.round(player.speed * 2.2);
      this.elSpeed.textContent = String(kmh);
      this.elSpeedUnit.textContent = player.gliding ? 'GLIDE' : 'km/h';
      this.elModeBadge.textContent = player.gliding ? 'SKY-GLIDER' : 'ON FOOT';
      this.elModeBadge.classList.toggle('vehicle', false);
      this.elGaugeLabel.textContent = 'STAMINA';
      this.elGaugeFill.style.width = `${Math.round(player.stamina * 100)}%`;
      this.elGaugeFill.classList.toggle('boost', false);
    }

    // Floating 3D-projected objective diamond pin
    if (target && !state.mapOpen) {
      const ty = getTerrainHeight(target.x, target.z) + 26;
      const proj = projectPointToScreen(target.x, ty, target.z, viewProj, width, height);
      if (proj && proj.visible && proj.depth < 420 && proj.x > 40 && proj.x < width - 40 && proj.y > 70 && proj.y < height - 100) {
        this.elObjMarker.style.display = 'flex';
        this.elObjMarker.style.left = `${proj.x}px`;
        this.elObjMarker.style.top = `${proj.y}px`;
        this.elObjDist.textContent = `${quests.getDistanceToTarget(px, pz)}m`;
      } else {
        this.elObjMarker.style.display = 'none';
      }
    } else {
      this.elObjMarker.style.display = 'none';
    }

    // Contextual interaction prompt
    let promptHtml = '';
    if (nearbyBeacon) {
      promptHtml = `<span class="key-cap">E</span> Ignite ${nearbyBeacon.name}`;
    } else if (inVehicle) {
      promptHtml = `<span class="key-cap">F</span> Dismount Rover`;
    } else if (canMount) {
      promptHtml = `<span class="key-cap">F</span> Drive Wind-Skiff`;
    } else if (!player.grounded && !player.gliding && player.stamina > 0.15) {
      promptHtml = `<span class="key-cap">Space</span> Open Sky-Glider`;
    }
    if (promptHtml && !state.mapOpen) {
      this.elPrompt.innerHTML = promptHtml;
      this.elPrompt.classList.remove('hidden');
    } else {
      this.elPrompt.classList.add('hidden');
    }

    // Discovery / objective banner
    if (quests.banner && !state.mapOpen) {
      this.elBannerTitle.textContent = quests.banner.title;
      this.elBannerSub.textContent = quests.banner.subtitle;
      this.elBanner.classList.remove('hidden');
    } else {
      this.elBanner.classList.add('hidden');
    }

    // World map header stats
    if (state.mapOpen) {
      this.elMapStats.textContent = `${lit}/${quests.beacons.length} Beacons Lit  ·  ${quests.getRelicCount()}/${quests.relics.length} Relics  ·  ${quests.discoveredRegions.size}/5 Regions`;
    }
  }
}
