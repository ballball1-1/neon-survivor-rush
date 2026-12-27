/* src/engine.js — Core game simulation, wave director, demo AI, and build draft */
(function (root) {
  'use strict';

  const NR = (root.NR = root.NR || {});

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function distSq(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }

  class GameEngine {
    constructor(opts) {
      this.sound = opts.sound;
      this.store = opts.store;
      this.t = opts.t;
      this.onDraftOpen = opts.onDraftOpen || (() => {});
      this.onRunEnd = opts.onRunEnd || (() => {});
      this.onWaveChange = opts.onWaveChange || (() => {});
      this.onClassSwitch = opts.onClassSwitch || (() => {});
      this.onBossKilled = opts.onBossKilled || (() => {});
      this.onWaveCleared = opts.onWaveCleared || (() => {});

      this.mode = 'ai';
      this.phase = 'play'; // 'play' | 'draft' | 'victory' | 'gameover'
      this.running = true;
      this.nextId = 1;
      this.time = 0;

      this.shake = 0;
      this.camX = NR.WORLD.width * 0.5;
      this.camY = NR.WORLD.height * 0.5;

      // Inputs
      this.keys = Object.create(null);
      this.stick = { active: false, ox: 0, oy: 0, cx: 0, cy: 0, dx: 0, dy: 0, id: null };
      this.padVec = { x: 0, y: 0 };
      this.demoTouch = { active: false, x: 0, y: 0, ox: 0, oy: 0 };
      this.banner = { text: '', color: '#38e8ff', timer: 0 };

      this.resetRun('elementalist', true);
    }

    resetRun(classId, isDemo) {
      this.mode = isDemo ? 'ai' : 'human';
      this.phase = 'play';
      this.wave = 1;
      this.waveElapsed = 0;
      this.waveDuration = NR.WAVES[0].duration;
      this.spawnTimer = 0.25;
      this.elitesSpawned = 0;
      this.bossSpawned = false;
      this.bossKilledThisWave = false;
      this.classWindowOpen = !isDemo;

      this.score = 0;
      this.kills = 0;
      this.gold = 0;
      this.rerollCost = 10;
      this.draftOptions = [];

      this.enemies = [];
      this.projectiles = [];
      this.telegraphs = [];
      this.hazards = [];
      this.friendlyZones = [];
      this.pickups = [];
      this.wisps = [];
      this.turrets = [];
      this.particles = [];
      this.vfx = [];
      this.floats = [];
      this.afterimages = [];
      this.scorches = [];

      this.initPlayer(classId || 'elementalist', isDemo);
      this.camX = this.player.x;
      this.camY = this.player.y;
      this.shake = 0;

      // Seed immediate action so frame 1 is alive and engaging!
      this.seedOpeningWave(isDemo);
      this.onWaveChange(this.wave);
    }

    initPlayer(classId, isDemo) {
      const cls = NR.CLASSES[classId] || NR.CLASSES.elementalist;
      const soulBonus = isDemo ? 0 : (this.store.meta.soulRank || 0);
      const stats = Object.assign({}, cls.stats);
      stats.maxHp += soulBonus * 6;
      stats.damageMul += soulBonus * 0.03;

      this.player = {
        classId: cls.id,
        x: NR.WORLD.width * 0.5,
        y: NR.WORLD.height * 0.5,
        vx: 0, vy: 0,
        radius: 17,
        facing: 0,
        hp: stats.maxHp,
        stats,
        skills: Object.assign({}, cls.startSkills),
        cooldowns: Object.create(null),
        xp: 0,
        level: 1,
        xpNeed: 35,
        invuln: 0,
        hurtFlash: 0,
        freezeTimer: 0,
        slowTimer: 0,
        poisonFx: 0,
        auraRadius: 0,
        auraTick: 0,
        auraHealCd: 5.0,
      };
      if (isDemo) {
        // Showcase rich elemental + summon action right away in demo
        this.player.skills.chain_lightning = 1;
        this.player.skills.spirit_wisp = 1;
      }
      this.wisps = [];
      this.turrets = [];
    }

    switchClassInstant(classId) {
      if (this.mode !== 'human' || this.wave !== 1 || this.phase !== 'play') return false;
      const prevX = this.player.x, prevY = this.player.y;
      const cls = NR.CLASSES[classId];
      if (!cls) return false;
      this.initPlayer(classId, false);
      this.player.x = prevX;
      this.player.y = prevY;
      this.store.meta.lastClass = classId;
      this.vfx.push({ kind: 'ring', x: prevX, y: prevY, r0: 10, r1: 115, life: 0.4, maxLife: 0.4, color: cls.color, fill: cls.glow });
      this.spawnBurst(prevX, prevY, cls.color, 20, 220);
      this.sound.playSelect();
      this.onClassSwitch(classId);
      return true;
    }

    seedOpeningWave(isDemo) {
      const p = this.player;
      const initialTypes = isDemo
        ? ['imp', 'imp', 'swarmer', 'frost_mage', 'venom_spitter', 'slow_weaver', 'imp', 'swarmer']
        : ['imp', 'imp', 'imp', 'frost_mage', 'imp'];
      for (let i = 0; i < initialTypes.length; i++) {
        const a = (Math.PI * 2 * i) / initialTypes.length + 0.35;
        const dist = isDemo ? (185 + (i % 3) * 45) : (230 + (i % 2) * 55);
        this.spawnEnemyAt(initialTypes[i], p.x + Math.cos(a) * dist, p.y + Math.sin(a) * dist);
      }
      if (isDemo) {
        this.waveDuration = 26;
      }
    }

    exportCheckpoint() {
      const p = this.player;
      return {
        v: 1,
        wave: this.wave,
        score: this.score,
        kills: this.kills,
        gold: this.gold,
        classId: p.classId,
        hp: Math.round(p.hp),
        level: p.level,
        xp: p.xp,
        xpNeed: p.xpNeed,
        stats: Object.assign({}, p.stats),
        skills: Object.assign({}, p.skills),
      };
    }

    restoreCheckpoint(snap) {
      this.resetRun(snap.classId, false);
      this.wave = clamp(snap.wave, 1, NR.WORLD.totalWaves);
      this.score = snap.score || 0;
      this.kills = snap.kills || 0;
      this.gold = snap.gold || 0;
      this.player.stats = Object.assign({}, this.player.stats, snap.stats || {});
      this.player.skills = Object.assign({}, snap.skills || this.player.skills);
      this.player.hp = clamp(snap.hp || this.player.stats.maxHp, 1, this.player.stats.maxHp);
      this.player.level = snap.level || 1;
      this.player.xp = snap.xp || 0;
      this.player.xpNeed = snap.xpNeed || 35;
      this.classWindowOpen = this.wave === 1;
      this.startWave(this.wave, false);
    }

    startWave(waveNum, saveCheckpointNow = true) {
      this.wave = clamp(waveNum, 1, NR.WORLD.totalWaves);
      const cfg = NR.WAVES[this.wave - 1];
      this.phase = 'play';
      this.waveElapsed = 0;
      this.waveDuration = cfg.duration;
      this.spawnTimer = 0.4;
      this.elitesSpawned = 0;
      this.bossSpawned = false;
      this.bossKilledThisWave = false;
      this.classWindowOpen = this.mode === 'human' && this.wave === 1;
      this.enemies = [];
      this.projectiles = [];
      this.telegraphs = [];
      this.hazards = [];
      this.friendlyZones = [];
      this.pickups = [];
      this.player.hp = Math.min(this.player.stats.maxHp, this.player.hp + Math.round(this.player.stats.maxHp * 0.22));
      this.player.freezeTimer = 0;
      this.player.slowTimer = 0;

      if (cfg.boss) {
        const bDef = NR.ENEMIES[cfg.boss];
        this.showBanner(this.t('banner_boss', { name: this.t(bDef.nameKey) }), '#ff3b6b', 2.6);
        this.sound.playBossSpawn();
      } else if (cfg.elites) {
        this.showBanner(this.t('banner_elite', { w: this.wave }), '#ffbd3d', 2.1);
      } else {
        this.showBanner(this.t('banner_wave', { w: this.wave }), '#38e8ff', 1.7);
      }

      if (this.mode === 'human' && saveCheckpointNow) {
        this.store.saveCheckpoint(this.exportCheckpoint());
      }
      this.onWaveChange(this.wave);
    }

    showBanner(text, color, dur = 1.8) {
      this.banner.text = text;
      this.banner.color = color || '#38e8ff';
      this.banner.timer = dur;
    }

    addShake(amount) {
      if (this.mode === 'ai') amount *= 0.35;
      this.shake = Math.min(12, Math.max(this.shake, amount));
    }

    step(rawDt) {
      if (!this.running) return;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      this.time += dt;
      if (this.banner.timer > 0) this.banner.timer = Math.max(0, this.banner.timer - dt);
      if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 28);

      if (this.phase !== 'play') {
        this.updateParticles(dt);
        this.updateVfx(dt);
        return;
      }

      this.waveElapsed += dt;
      if (this.classWindowOpen && this.waveElapsed > 12) {
        this.classWindowOpen = false;
        this.onClassSwitch(this.player.classId);
      }

      this.updateWaveSpawner(dt);
      this.updatePlayer(dt);
      NR.Combat.updateSkills(this, dt);
      this.updateProjectiles(dt);
      this.updateTelegraphs(dt);
      this.updateHazards(dt);
      this.updateFriendlyZones(dt);
      this.updateEnemies(dt);
      this.updatePickups(dt);
      this.updateParticles(dt);
      this.updateVfx(dt);
      this.updateFloats(dt);

      // Smooth camera tracking
      const targetCamX = this.player.x + this.player.vx * 0.08;
      const targetCamY = this.player.y + this.player.vy * 0.08;
      this.camX += (targetCamX - this.camX) * Math.min(1, dt * 8);
      this.camY += (targetCamY - this.camY) * Math.min(1, dt * 8);

      // Wave completion check
      if (this.waveElapsed >= this.waveDuration || this.bossKilledThisWave) {
        this.handleWaveEnd();
      }
    }

    updateWaveSpawner(dt) {
      const cfg = NR.WAVES[this.wave - 1];
      if (cfg.boss && !this.bossSpawned && this.waveElapsed >= 1.2) {
        this.bossSpawned = true;
        const a = Math.random() * Math.PI * 2;
        this.spawnEnemyAt(cfg.boss, this.player.x + Math.cos(a) * 320, this.player.y + Math.sin(a) * 320);
      }
      if (cfg.elites && this.elitesSpawned < cfg.elites) {
        const triggerAt = 4 + this.elitesSpawned * ((cfg.duration - 10) / Math.max(1, cfg.elites));
        if (this.waveElapsed >= triggerAt) {
          this.elitesSpawned++;
          this.spawnEdgeEnemy('elite_charger');
        }
      }

      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.enemies.length < cfg.maxEnemies) {
        this.spawnTimer = cfg.spawnRate * (this.mode === 'ai' ? 0.92 : 1.0);
        const batch = this.wave >= 6 ? 2 : 1;
        for (let b = 0; b < batch; b++) {
          if (this.enemies.length >= cfg.maxEnemies) break;
          const type = this.pickFromPool(cfg.pool);
          this.spawnEdgeEnemy(type);
        }
      }
    }

    pickFromPool(pool) {
      let total = 0;
      for (let i = 0; i < pool.length; i++) total += pool[i][1];
      let r = Math.random() * total;
      for (let i = 0; i < pool.length; i++) {
        r -= pool[i][1];
        if (r <= 0) return pool[i][0];
      }
      return pool[0][0];
    }

    spawnEdgeEnemy(type) {
      const a = Math.random() * Math.PI * 2;
      const dist = 340 + Math.random() * 140;
      const x = clamp(this.player.x + Math.cos(a) * dist, NR.WORLD.margin + 20, NR.WORLD.width - NR.WORLD.margin - 20);
      const y = clamp(this.player.y + Math.sin(a) * dist, NR.WORLD.margin + 20, NR.WORLD.height - NR.WORLD.margin - 20);
      this.spawnEnemyAt(type, x, y);
    }

    spawnEnemyAt(type, x, y) {
      const def = NR.ENEMIES[type];
      if (!def) return null;
      const cfg = NR.WAVES[this.wave - 1];
      const maxHp = Math.round(def.hp * cfg.hpScale);
      const e = {
        id: this.nextId++,
        type,
        x: clamp(x, NR.WORLD.margin + 20, NR.WORLD.width - NR.WORLD.margin - 20),
        y: clamp(y, NR.WORLD.margin + 20, NR.WORLD.height - NR.WORLD.margin - 20),
        vx: 0, vy: 0,
        radius: def.radius,
        hp: maxHp,
        maxHp,
        speed: def.speed,
        damage: Math.round(def.damage * cfg.dmgScale),
        isElite: !!def.isElite,
        isBoss: !!def.isBoss,
        hitFlash: 0,
        chillTimer: 0,
        stunTimer: 0,
        windupTimer: 0,
        chargeTimer: 0,
        chargeVx: 0,
        chargeVy: 0,
        chargeDmg: 0,
        skillCd: def.skillCd ? (1.1 + Math.random() * 1.4) : 0,
        bossPhase: -1,
        dead: false,
        anim: Math.random() * 6.28,
      };
      this.enemies.push(e);
      return e;
    }

    computeDemoInput() {
      const p = this.player;
      let ax = 0, ay = 0;

      // Stay comfortably inside arena
      const cx = NR.WORLD.width * 0.5, cy = NR.WORLD.height * 0.5;
      const toCenterDist = Math.hypot(cx - p.x, cy - p.y);
      if (toCenterDist > 360) {
        ax += ((cx - p.x) / toCenterDist) * 1.8;
        ay += ((cy - p.y) / toCenterDist) * 1.8;
      }

      // Dodge telegraphs & hazards strongly (except late in demo so round can naturally conclude)
      const reckless = this.waveElapsed > 21;
      if (!reckless) {
        for (let i = 0; i < this.telegraphs.length; i++) {
          const t = this.telegraphs[i];
          const dx = p.x - t.x, dy = p.y - t.y;
          const d = Math.hypot(dx, dy) || 1;
          const dangerR = (t.radius || t.outerR || 120) + 46;
          if (d < dangerR) { ax += (dx / d) * 3.4; ay += (dy / d) * 3.4; }
        }
        for (let i = 0; i < this.hazards.length; i++) {
          const h = this.hazards[i];
          const dx = p.x - h.x, dy = p.y - h.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d < h.radius + 45) { ax += (dx / d) * 2.8; ay += (dy / d) * 2.8; }
        }
      }

      // Kite nearby enemies
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        const dx = p.x - e.x, dy = p.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 155) {
          const w = reckless ? 0.35 : (1.9 * (155 - d) / 155);
          ax += (dx / d) * w;
          ay += (dy / d) * w;
        }
      }

      // Collect nearby gems/gold
      let nearDrop = null, bestDropD = 260 * 260;
      for (let i = 0; i < this.pickups.length; i++) {
        const pk = this.pickups[i];
        const d2 = distSq(p.x, p.y, pk.x, pk.y);
        if (d2 < bestDropD) { bestDropD = d2; nearDrop = pk; }
      }
      if (nearDrop) {
        const dx = nearDrop.x - p.x, dy = nearDrop.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        ax += (dx / d) * 1.1;
        ay += (dy / d) * 1.1;
      }

      // Smooth figure-8 orbit drift so demo is always lively
      ax += Math.cos(this.time * 0.9) * 0.75;
      ay += Math.sin(this.time * 1.35) * 0.75;

      const len = Math.hypot(ax, ay) || 1;
      return { x: ax / len, y: ay / len };
    }

    updatePlayer(dt) {
      const p = this.player;
      if (p.invuln > 0) p.invuln -= dt;
      if (p.hurtFlash > 0) p.hurtFlash -= dt;
      if (p.freezeTimer > 0) p.freezeTimer -= dt;
      if (p.slowTimer > 0) p.slowTimer -= dt;
      if (p.poisonFx > 0) p.poisonFx -= dt;

      if (p.stats.hpRegen > 0 && p.hp < p.stats.maxHp) {
        p.hp = Math.min(p.stats.maxHp, p.hp + p.stats.hpRegen * dt);
      }

      let ix = 0, iy = 0;
      if (this.mode === 'ai') {
        const ai = this.computeDemoInput();
        ix = ai.x; iy = ai.y;
        this.demoTouch.active = true;
        this.demoTouch.x = ix;
        this.demoTouch.y = iy;
      } else {
        this.demoTouch.active = false;
        if (this.keys.KeyW || this.keys.ArrowUp) iy -= 1;
        if (this.keys.KeyS || this.keys.ArrowDown) iy += 1;
        if (this.keys.KeyA || this.keys.ArrowLeft) ix -= 1;
        if (this.keys.KeyD || this.keys.ArrowRight) ix += 1;
        if (Math.hypot(this.padVec.x, this.padVec.y) > 0.12) {
          ix = this.padVec.x; iy = this.padVec.y;
        }
        if (this.stick.active && Math.hypot(this.stick.dx, this.stick.dy) > 0.05) {
          ix = this.stick.dx; iy = this.stick.dy;
        }
        const m = Math.hypot(ix, iy);
        if (m > 1) { ix /= m; iy /= m; }
      }

      const spd = NR.Combat.effectiveMoveSpeed(p);
      p.vx = ix * spd;
      p.vy = iy * spd;
      p.x = clamp(p.x + p.vx * dt, NR.WORLD.margin, NR.WORLD.width - NR.WORLD.margin);
      p.y = clamp(p.y + p.vy * dt, NR.WORLD.margin, NR.WORLD.height - NR.WORLD.margin);
      if (Math.hypot(ix, iy) > 0.15) {
        p.facing = Math.atan2(iy, ix);
        if (Math.abs(ix) > 0.12) p.facingX = ix < 0 ? -1 : 1;
        p.walkTime = (p.walkTime || 0) + dt * 11;
        if (spd > 265 && Math.random() < 0.28) {
          this.afterimages.push({ x: p.x, y: p.y, r: p.radius, sprite: 'hero-' + p.classId, flip: (p.facingX || 1) < 0, color: NR.CLASSES[p.classId].color, life: 0.16, maxLife: 0.16, drawSize: 64 });
        }
      }
    }

    updateProjectiles(dt) {
      const p = this.player;
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const pr = this.projectiles[i];
        pr.life -= dt;
        if (pr.life <= 0) { this.projectiles.splice(i, 1); continue; }

        if (pr.kind === 'axe') {
          pr.phase += dt * 2.1;
          pr.spin += dt * 15;
          const dist = Math.sin(Math.min(Math.PI, pr.phase * Math.PI * 0.5)) * pr.range;
          const curve = pr.phase * 1.1;
          pr.x = p.x + Math.cos(pr.angle + curve) * dist;
          pr.y = p.y + Math.sin(pr.angle + curve) * dist;
          if (pr.phase >= 2) { this.projectiles.splice(i, 1); continue; }
        } else {
          pr.x += pr.vx * dt;
          pr.y += pr.vy * dt;
        }

        if (pr.kind === 'fireball' && Math.random() < 0.65) {
          this.spawnParticle(pr.x, pr.y, '#ff9a3c', (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40, 0.22, 4);
        }

        for (let j = 0; j < this.enemies.length; j++) {
          const e = this.enemies[j];
          if (e.dead || pr.hitIds.has(e.id)) continue;
          const rr = pr.radius + e.radius;
          if (distSq(pr.x, pr.y, e.x, e.y) > rr * rr) continue;

          pr.hitIds.add(e.id);
          if (pr.kind === 'fireball') {
            this.vfx.push({ kind: 'ring', x: pr.x, y: pr.y, r0: 10, r1: pr.blastRadius, life: 0.34, maxLife: 0.34, color: '#ff7b29', fill: 'rgba(255,123,41,0.32)' });
            this.vfx.push({ kind: 'ring', x: pr.x, y: pr.y, r0: 6, r1: pr.blastRadius * 0.65, life: 0.18, maxLife: 0.18, color: '#fff2b2', fill: 'rgba(255,240,180,0.45)' });
            if (this.scorches.length < 24) this.scorches.push({ x: pr.x, y: pr.y, r: pr.blastRadius * 0.72, life: 3.2, maxLife: 3.2 });
            this.spawnBurst(pr.x, pr.y, '#ff8a3d', 16, 220);
            this.spawnBurst(pr.x, pr.y, '#ffe48a', 8, 150);
            this.addShake(3.2);
            for (let k = 0; k < this.enemies.length; k++) {
              const e2 = this.enemies[k];
              if (!e2.dead && distSq(pr.x, pr.y, e2.x, e2.y) <= (pr.blastRadius + e2.radius) ** 2) {
                this.damageEnemy(e2, pr.dmg, pr.crit, '#ff9447', pr.archetype);
              }
            }
            pr.life = 0;
            break;
          } else {
            this.damageEnemy(e, pr.dmg, pr.crit, pr.color, pr.archetype, pr.lifestealOk);
            if (pr.kind !== 'axe') {
              if (pr.pierce > 0) pr.pierce--;
              else { pr.life = 0; break; }
            }
          }
        }
      }
    }

    updateTelegraphs(dt) {
      for (let i = this.telegraphs.length - 1; i >= 0; i--) {
        const tel = this.telegraphs[i];
        tel.elapsed += dt;
        if (tel.elapsed >= tel.duration) {
          NR.Combat.resolveTelegraph(this, tel);
          this.telegraphs.splice(i, 1);
        }
      }
    }

    updateHazards(dt) {
      const p = this.player;
      for (let i = this.hazards.length - 1; i >= 0; i--) {
        const h = this.hazards[i];
        h.life -= dt;
        if (h.life <= 0) { this.hazards.splice(i, 1); continue; }
        h.tick -= dt;
        if (h.tick <= 0) {
          h.tick = 0.45;
          if (distSq(p.x, p.y, h.x, h.y) <= (h.radius + p.radius * 0.4) ** 2) {
            this.hurtPlayer(Math.max(4, Math.round(h.dps * 0.45)), true);
            p.poisonFx = 0.7;
          }
        }
      }
    }

    updateFriendlyZones(dt) {
      for (let i = this.friendlyZones.length - 1; i >= 0; i--) {
        const z = this.friendlyZones[i];
        z.life -= dt;
        if (z.life <= 0) { this.friendlyZones.splice(i, 1); continue; }
        z.tickTimer -= dt;
        if (z.tickTimer <= 0) {
          z.tickTimer = 0.35;
          for (let j = 0; j < this.enemies.length; j++) {
            const e = this.enemies[j];
            if (e.dead || distSq(z.x, z.y, e.x, e.y) > (z.radius + e.radius) ** 2) continue;
            const { dmg, crit } = NR.Combat.calcDamage(this.player, z.tickDamage, 'elementalist');
            this.damageEnemy(e, dmg, crit, '#6aff64', 'elementalist');
          }
        }
      }
    }

    updateEnemies(dt) {
      const p = this.player;
      const cfg = NR.WAVES[this.wave - 1];
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (e.dead) { this.enemies.splice(i, 1); continue; }
        e.anim += dt * 4;
        if (e.hitFlash > 0) e.hitFlash -= dt;
        if (e.chillTimer > 0) e.chillTimer -= dt;
        if (e.stunTimer > 0) { e.stunTimer -= dt; continue; }

        if (e.chargeTimer > 0) {
          e.chargeTimer -= dt;
          e.x = clamp(e.x + e.chargeVx * dt, NR.WORLD.margin, NR.WORLD.width - NR.WORLD.margin);
          e.y = clamp(e.y + e.chargeVy * dt, NR.WORLD.margin, NR.WORLD.height - NR.WORLD.margin);
          if (Math.random() < 0.65) {
            this.afterimages.push({ x: e.x, y: e.y, r: e.radius, enemyType: e.type, flip: e.chargeVx < 0, color: '#ff2e55', life: 0.24, maxLife: 0.24 });
          }
          if (distSq(e.x, e.y, p.x, p.y) <= (e.radius + p.radius) ** 2) {
            this.hurtPlayer(e.chargeDmg || e.damage);
          }
          continue;
        }

        if (e.windupTimer > 0) {
          e.windupTimer -= dt;
          continue;
        }

        NR.Combat.updateEnemySkill(this, e, dt, cfg.dmgScale);

        const def = NR.ENEMIES[e.type];
        const dx = p.x - e.x, dy = p.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        const chillMul = e.chillTimer > 0 ? 0.55 : 1.0;
        let moveFactor = 1.0;
        if (def.preferredDist && d < def.preferredDist) moveFactor = d < def.preferredDist * 0.65 ? -0.45 : 0.15;

        const targetVx = (dx / d) * e.speed * chillMul * moveFactor;
        const targetVy = (dy / d) * e.speed * chillMul * moveFactor;
        e.vx += (targetVx - e.vx) * Math.min(1, dt * 7);
        e.vy += (targetVy - e.vy) * Math.min(1, dt * 7);
        e.x = clamp(e.x + e.vx * dt, NR.WORLD.margin, NR.WORLD.width - NR.WORLD.margin);
        e.y = clamp(e.y + e.vy * dt, NR.WORLD.margin, NR.WORLD.height - NR.WORLD.margin);

        // Soft separation with a few neighbors
        for (let j = i - 1; j >= Math.max(0, i - 6); j--) {
          const o = this.enemies[j];
          if (o.dead) continue;
          const sx = e.x - o.x, sy = e.y - o.y;
          const minD = e.radius + o.radius;
          const sd2 = sx * sx + sy * sy;
          if (sd2 > 0.1 && sd2 < minD * minD) {
            const sd = Math.sqrt(sd2);
            const push = (minD - sd) * 0.35;
            e.x += (sx / sd) * push; e.y += (sy / sd) * push;
            o.x -= (sx / sd) * push; o.y -= (sy / sd) * push;
          }
        }

        if (distSq(e.x, e.y, p.x, p.y) <= (e.radius + p.radius - 2) ** 2) {
          this.hurtPlayer(e.damage);
        }
      }
    }

    damageEnemy(e, dmg, crit, color, archetype, allowLifesteal) {
      if (e.dead) return;
      e.hp -= dmg;
      e.hitFlash = 0.075;
      this.spawnFloatText(e.x + (Math.random() - 0.5) * 16, e.y - e.radius, crit ? dmg + '!' : String(dmg), crit ? '#ffd166' : (color || '#ffffff'), crit);
      this.sound.playHit(crit);

      const p = this.player;
      if (p.stats.lifesteal > 0 && (allowLifesteal || archetype === 'berserker')) {
        if (Math.random() < p.stats.lifesteal * 2.2 && p.hp < p.stats.maxHp) {
          const heal = Math.max(2, Math.round(dmg * p.stats.lifesteal * 0.65));
          p.hp = Math.min(p.stats.maxHp, p.hp + heal);
          this.spawnFloatText(p.x, p.y - 24, '+' + heal, '#5ef2a8', false);
        }
      }

      if (e.hp <= 0) {
        e.dead = true;
        this.kills++;
        const def = NR.ENEMIES[e.type];
        this.score += def.score;
        this.spawnBurst(e.x, e.y, def.color, e.isBoss ? 36 : e.isElite ? 22 : 10, e.isBoss ? 290 : 175);
        this.vfx.push({ kind: 'ring', x: e.x, y: e.y, r0: 6, r1: e.radius * 2.4, life: 0.24, maxLife: 0.24, color: def.color });
        this.sound.playKill(e.isBoss || e.isElite);
        if (e.isBoss || e.isElite) this.addShake(e.isBoss ? 8 : 5);

        // Drops
        this.pickups.push({ kind: 'xp', x: e.x - 6, y: e.y, val: def.xp, mag: false });
        if (Math.random() < 0.72 || e.isElite || e.isBoss) {
          this.pickups.push({ kind: 'gold', x: e.x + 8, y: e.y, val: Math.max(1, Math.round(def.gold * p.stats.goldMul)), mag: false });
        }
        if ((e.isElite || e.isBoss || Math.random() < 0.045) && p.hp < p.stats.maxHp * 0.92) {
          this.pickups.push({ kind: 'heal', x: e.x, y: e.y - 10, val: 26, mag: false });
        }
        if (e.isBoss) {
          this.bossKilledThisWave = true;
          this.score += 500;
          this.gold += 30;
          this.onBossKilled(this.wave);
        }
      }
    }

    hurtPlayer(rawDmg, isDot = false) {
      const p = this.player;
      if (!isDot && p.invuln > 0) return;
      const dmg = Math.max(2, Math.round(rawDmg - p.stats.armor * (isDot ? 0.35 : 0.75)));
      p.hp -= dmg;
      p.hurtFlash = 0.22;
      if (!isDot) p.invuln = 0.42;
      this.spawnFloatText(p.x, p.y - 26, '-' + dmg, '#ff4676', true);
      this.addShake(isDot ? 2.0 : 5.5);
      this.sound.playHurt();
      if (this.mode === 'human' && !this.sound.muted && navigator.vibrate) {
        try { navigator.vibrate(isDot ? 10 : 22); } catch (e) {}
      }

      if (p.hp <= 0) {
        p.hp = 0;
        if (this.mode === 'ai') {
          this.resetRun(NR.CLASS_ORDER[Math.floor(Math.random() * 3)], true);
        } else {
          this.phase = 'gameover';
          this.sound.playGameOver();
          this.finishRun(false);
        }
      }
    }

    updatePickups(dt) {
      const p = this.player;
      const pullR2 = p.stats.pickup * p.stats.pickup;
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const pk = this.pickups[i];
        const d2 = distSq(p.x, p.y, pk.x, pk.y);
        if (d2 < pullR2) pk.mag = true;
        if (pk.mag) {
          const d = Math.sqrt(d2) || 1;
          pk.x += ((p.x - pk.x) / d) * 560 * dt;
          pk.y += ((p.y - pk.y) / d) * 560 * dt;
        }
        if (d2 <= (p.radius + 14) ** 2) {
          if (pk.kind === 'xp') {
            p.xp += pk.val;
            if (p.xp >= p.xpNeed) {
              p.xp -= p.xpNeed;
              p.level++;
              p.xpNeed = Math.round(p.xpNeed * 1.32 + 12);
              p.stats.maxHp += 6;
              p.hp = Math.min(p.stats.maxHp, p.hp + 12);
              p.stats.damageMul += 0.04;
              this.spawnFloatText(p.x, p.y - 38, this.t('lv_pill', { n: p.level }), '#ffd166', true);
              this.vfx.push({ kind: 'ring', x: p.x, y: p.y, r0: 14, r1: 95, life: 0.35, maxLife: 0.35, color: '#38e8ff' });
            }
            this.sound.playPickup(false);
          } else if (pk.kind === 'gold') {
            this.gold += pk.val;
            this.score += pk.val * 3;
            this.sound.playPickup(true);
          } else if (pk.kind === 'heal') {
            p.hp = Math.min(p.stats.maxHp, p.hp + pk.val);
            this.spawnFloatText(p.x, p.y - 28, '+' + pk.val, '#5ef2a8', false);
            this.sound.playPickup(false);
          }
          this.pickups.splice(i, 1);
        }
      }
    }

    handleWaveEnd() {
      if (this.mode === 'ai') {
        const nextCls = NR.CLASS_ORDER[(NR.CLASS_ORDER.indexOf(this.player.classId) + 1) % 3];
        this.resetRun(nextCls, true);
        return;
      }

      // Sweep remaining pickups into player
      for (let i = 0; i < this.pickups.length; i++) {
        const pk = this.pickups[i];
        if (pk.kind === 'gold') this.gold += pk.val;
        else if (pk.kind === 'xp') this.player.xp += pk.val;
      }
      this.pickups = [];
      this.score += this.wave * 100;
      this.gold += 14 + this.wave * 4;
      this.onWaveCleared(this.wave);

      if (this.wave >= NR.WORLD.totalWaves) {
        this.phase = 'victory';
        this.score += 1200;
        this.sound.playVictory();
        this.finishRun(true);
        return;
      }

      this.phase = 'draft';
      this.rerollCost = 10;
      this.draftOptions = this.rollDraftOptions();
      this.sound.playWaveClear();
      this.onDraftOpen(this.draftOptions, this.gold, this.rerollCost);
    }

    rollDraftOptions() {
      const p = this.player;
      const candidates = [];

      // Skill upgrade or unlock cards
      for (const id in NR.SKILLS) {
        const sk = NR.SKILLS[id];
        const curLv = p.skills[id] || 0;
        if (curLv >= sk.maxLevel) continue;
        const owned = curLv > 0;
        const sameClass = sk.archetype === p.classId;
        const weight = (owned ? 42 : 20) + (sameClass ? 28 : 0);
        const rarity = curLv >= 3 ? 'epic' : (owned ? 'rare' : 'common');
        candidates.push({
          type: 'skill',
          id: 'skill_' + id,
          skillId: id,
          nextLv: curLv + 1,
          icon: sk.icon,
          rarity,
          archetype: sk.archetype,
          nameKey: sk.nameKey,
          descKey: sk.descKey,
          weight,
        });
      }

      // Stat & synergy cards
      for (let i = 0; i < NR.UPGRADE_CARDS.length; i++) {
        const u = NR.UPGRADE_CARDS[i];
        const match = u.archetype === 'any' || u.archetype === p.classId;
        const w = NR.RARITIES[u.rarity].weight * (match ? 1.25 : 0.45);
        candidates.push({
          type: 'upgrade',
          id: u.id,
          card: u,
          icon: u.icon,
          rarity: u.rarity,
          archetype: u.archetype,
          nameKey: u.nameKey,
          descKey: u.descKey,
          weight: w,
        });
      }

      const chosen = [];
      const pool = candidates.slice();
      for (let slot = 0; slot < 3 && pool.length > 0; slot++) {
        let sum = 0;
        for (let i = 0; i < pool.length; i++) sum += pool[i].weight;
        let r = Math.random() * sum;
        let pickIdx = 0;
        for (let i = 0; i < pool.length; i++) {
          r -= pool[i].weight;
          if (r <= 0) { pickIdx = i; break; }
        }
        chosen.push(pool.splice(pickIdx, 1)[0]);
      }
      return chosen;
    }

    pickDraftOption(index) {
      if (this.phase !== 'draft') return false;
      const opt = this.draftOptions[index];
      if (!opt) return false;
      if (opt.type === 'skill') {
        this.player.skills[opt.skillId] = opt.nextLv;
      } else if (opt.card) {
        opt.card.apply(this.player);
      }
      this.sound.playSelect();
      this.startWave(this.wave + 1, true);
      return true;
    }

    rerollDraft() {
      if (this.phase !== 'draft' || this.gold < this.rerollCost) return false;
      this.gold -= this.rerollCost;
      this.rerollCost += 5;
      this.draftOptions = this.rollDraftOptions();
      this.sound.playSelect();
      this.onDraftOpen(this.draftOptions, this.gold, this.rerollCost);
      return true;
    }

    finishRun(victory) {
      const summary = {
        victory,
        score: this.score,
        wave: this.wave,
        kills: this.kills,
        gold: this.gold,
        classId: this.player.classId,
        skills: Object.assign({}, this.player.skills),
      };
      this.store.recordRunEnd(summary);
      this.onRunEnd(summary);
    }

    spawnParticle(x, y, color, vx, vy, life, size) {
      if (this.particles.length >= 160) return;
      this.particles.push({ x, y, color, vx, vy, life, maxLife: life, size });
    }

    spawnBurst(x, y, color, count, speed) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = speed * (0.35 + Math.random() * 0.75);
        this.spawnParticle(x, y, color, Math.cos(a) * s, Math.sin(a) * s, 0.25 + Math.random() * 0.28, 2.5 + Math.random() * 3.5);
      }
    }

    spawnFloatText(x, y, text, color, big) {
      if (this.floats.length >= 34) this.floats.shift();
      this.floats.push({ x, y, text, color, big, life: 0.65, maxLife: 0.65 });
    }

    updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) { this.particles.splice(i, 1); continue; }
        pt.x += pt.vx * dt; pt.y += pt.vy * dt;
        pt.vx *= 0.92; pt.vy *= 0.92;
      }
      for (let i = this.afterimages.length - 1; i >= 0; i--) {
        const a = this.afterimages[i];
        a.life -= dt;
        if (a.life <= 0) this.afterimages.splice(i, 1);
      }
      for (let i = this.scorches.length - 1; i >= 0; i--) {
        this.scorches[i].life -= dt;
        if (this.scorches[i].life <= 0) this.scorches.splice(i, 1);
      }
    }

    updateVfx(dt) {
      for (let i = this.vfx.length - 1; i >= 0; i--) {
        const v = this.vfx[i];
        v.life -= dt;
        if (v.life <= 0) this.vfx.splice(i, 1);
      }
    }

    updateFloats(dt) {
      for (let i = this.floats.length - 1; i >= 0; i--) {
        const f = this.floats[i];
        f.life -= dt;
        f.y -= 36 * dt;
        if (f.life <= 0) this.floats.splice(i, 1);
      }
    }
  }

  NR.GameEngine = GameEngine;
})(window);
