/* src/combat.js — Player skills, summons, and enemy telegraphs for 暗夜无双 */
(function (root) {
  'use strict';

  const NR = (root.NR = root.NR || {});

  function distSq(ax, ay, bx, by) {
    const dx = ax - bx, dy = ay - by;
    return dx * dx + dy * dy;
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function angleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  const Combat = {
    getBerserkRatio(p) {
      if (!p.stats.berserkScale) return 0;
      const missing = clamp(1 - p.hp / Math.max(1, p.stats.maxHp), 0, 0.85);
      return missing * p.stats.berserkScale;
    },

    effectiveAttackSpeed(p) {
      return p.stats.attackSpeed * (1 + Combat.getBerserkRatio(p) * 0.65);
    },

    effectiveMoveSpeed(p) {
      let spd = p.stats.speed * (1 + Combat.getBerserkRatio(p) * 0.30);
      if (p.freezeTimer > 0) return 0;
      if (p.slowTimer > 0) spd *= 0.55;
      return spd;
    },

    calcDamage(p, base, archetype) {
      let mul = p.stats.damageMul;
      if (archetype === 'elementalist') mul *= (1 + p.stats.elemBonus);
      else if (archetype === 'summoner') mul *= (1 + p.stats.summonBonus);
      else if (archetype === 'berserker') mul *= (1 + p.stats.meleeBonus);
      const crit = Math.random() < p.stats.critChance;
      const dmg = Math.max(1, Math.round(base * mul * (crit ? p.stats.critMul : 1)));
      return { dmg, crit };
    },

    nearestEnemy(g, x, y, maxRange = 9999) {
      let best = null, bestD = maxRange * maxRange;
      for (let i = 0; i < g.enemies.length; i++) {
        const e = g.enemies[i];
        if (e.dead) continue;
        const d = distSq(x, y, e.x, e.y);
        if (d < bestD) { bestD = d; best = e; }
      }
      return best;
    },

    updateSkills(g, dt) {
      const p = g.player;
      const spdMul = Combat.effectiveAttackSpeed(p);
      const areaMul = 1 + p.stats.areaBonus;

      for (const id in p.skills) {
        const lv = p.skills[id];
        if (!lv) continue;
        const idx = clamp(lv - 1, 0, 4);
        const def = NR.SKILLS[id];
        if (!def) continue;

        if (id === 'spirit_wisp') {
          Combat.syncWisps(g, def, idx);
          continue;
        }
        if (id === 'aegis_aura') {
          Combat.updateAegisAura(g, def, idx, dt, areaMul);
          continue;
        }

        p.cooldowns[id] = (p.cooldowns[id] || 0) - dt * spdMul;
        if (p.cooldowns[id] > 0) continue;

        if (id === 'arcane_turret') {
          p.cooldowns[id] = def.deployCd[idx];
          Combat.deployTurret(g, def, idx);
        } else if (id === 'wind_blade') {
          p.cooldowns[id] = def.cooldown[idx];
          Combat.castWindBlade(g, def, idx);
        } else if (id === 'fireball') {
          p.cooldowns[id] = def.cooldown[idx];
          Combat.castFireball(g, def, idx, areaMul);
        } else if (id === 'chain_lightning') {
          p.cooldowns[id] = def.cooldown[idx];
          Combat.castChainLightning(g, def, idx, areaMul);
        } else if (id === 'frost_nova') {
          p.cooldowns[id] = def.cooldown[idx];
          Combat.castFrostNova(g, def, idx, areaMul);
        } else if (id === 'venom_field') {
          p.cooldowns[id] = def.cooldown[idx];
          Combat.castVenomField(g, def, idx, areaMul);
        } else if (id === 'whirlwind') {
          p.cooldowns[id] = def.cooldown[idx];
          Combat.castWhirlwind(g, def, idx, areaMul);
        } else if (id === 'earth_slam') {
          p.cooldowns[id] = def.cooldown[idx];
          Combat.castEarthSlam(g, def, idx, areaMul);
        } else if (id === 'blood_axes') {
          p.cooldowns[id] = def.cooldown[idx];
          Combat.castBloodAxes(g, def, idx, areaMul);
        }
      }

      Combat.updateSummons(g, dt, areaMul);
    },

    castWindBlade(g, def, idx) {
      const p = g.player;
      const target = Combat.nearestEnemy(g, p.x, p.y, 560);
      const baseAngle = target ? Math.atan2(target.y - p.y, target.x - p.x) : p.facing;
      const count = def.count[idx];
      const spread = 0.16;
      for (let i = 0; i < count; i++) {
        const a = baseAngle + (i - (count - 1) / 2) * spread;
        const { dmg, crit } = Combat.calcDamage(p, def.damage[idx], 'elementalist');
        g.projectiles.push({
          kind: 'wind', x: p.x + Math.cos(a) * 18, y: p.y + Math.sin(a) * 18,
          vx: Math.cos(a) * 580, vy: Math.sin(a) * 580, angle: a,
          radius: 15, dmg, crit, pierce: def.pierce[idx], hitIds: new Set(),
          life: 0.95, color: def.color, archetype: 'elementalist',
        });
      }
      g.sound.playWind();
    },

    castFireball(g, def, idx, areaMul) {
      const p = g.player;
      const count = def.count[idx];
      const targets = g.enemies.filter(e => !e.dead).sort((a, b) => distSq(p.x, p.y, a.x, a.y) - distSq(p.x, p.y, b.x, b.y));
      for (let i = 0; i < count; i++) {
        const t = targets[i] || targets[0];
        const a = t ? Math.atan2(t.y - p.y, t.x - p.x) + (i * 0.14) : p.facing + i * 0.6;
        const { dmg, crit } = Combat.calcDamage(p, def.damage[idx], 'elementalist');
        g.projectiles.push({
          kind: 'fireball', x: p.x + Math.cos(a) * 18, y: p.y + Math.sin(a) * 18,
          vx: Math.cos(a) * 410, vy: Math.sin(a) * 410, angle: a,
          radius: 13, dmg, crit, blastRadius: def.radius[idx] * areaMul,
          pierce: 0, hitIds: new Set(), life: 1.3, color: def.color, archetype: 'elementalist',
        });
      }
      g.sound.playFire();
    },

    castChainLightning(g, def, idx, areaMul) {
      const p = g.player;
      const range = def.range[idx] * areaMul;
      const first = Combat.nearestEnemy(g, p.x, p.y, range + 90);
      if (!first) { p.cooldowns.chain_lightning = 0.25; return; }
      const visited = new Set();
      let cur = first, prevX = p.x, prevY = p.y;
      const points = [{ x: prevX, y: prevY }];
      const bounces = def.bounces[idx];
      for (let b = 0; b < bounces && cur; b++) {
        visited.add(cur.id);
        points.push({ x: cur.x, y: cur.y });
        const { dmg, crit } = Combat.calcDamage(p, def.damage[idx], 'elementalist');
        g.damageEnemy(cur, dmg, crit, '#73b8ff', 'elementalist');
        g.spawnBurst(cur.x, cur.y, '#9be2ff', 5, 130);
        cur.stunTimer = Math.max(cur.stunTimer, 0.12);
        prevX = cur.x; prevY = cur.y;
        let next = null, bestD = range * range;
        for (let i = 0; i < g.enemies.length; i++) {
          const cand = g.enemies[i];
          if (cand.dead || visited.has(cand.id)) continue;
          const d = distSq(prevX, prevY, cand.x, cand.y);
          if (d < bestD) { bestD = d; next = cand; }
        }
        cur = next;
      }
      g.vfx.push({ kind: 'lightning', points, life: 0.22, maxLife: 0.22, color: '#73b8ff' });
      g.sound.playLightning();
    },

    castFrostNova(g, def, idx, areaMul) {
      const p = g.player;
      const r = def.radius[idx] * areaMul;
      g.vfx.push({ kind: 'ring', x: p.x, y: p.y, r0: 16, r1: r, life: 0.34, maxLife: 0.34, color: '#7ef4ff', fill: 'rgba(126,244,255,0.16)' });
      for (let i = 0; i < g.enemies.length; i++) {
        const e = g.enemies[i];
        if (e.dead || distSq(p.x, p.y, e.x, e.y) > (r + e.radius) * (r + e.radius)) continue;
        const { dmg, crit } = Combat.calcDamage(p, def.damage[idx], 'elementalist');
        g.damageEnemy(e, dmg, crit, '#7ef4ff', 'elementalist');
        e.chillTimer = Math.max(e.chillTimer, def.slowDur[idx]);
      }
      g.spawnBurst(p.x, p.y, '#7ef4ff', 14, 180);
      g.sound.playFrost();
    },

    castVenomField(g, def, idx, areaMul) {
      const p = g.player;
      const target = Combat.nearestEnemy(g, p.x, p.y, 420);
      const tx = target ? target.x : p.x + Math.cos(p.facing) * 120;
      const ty = target ? target.y : p.y + Math.sin(p.facing) * 120;
      g.friendlyZones.push({
        kind: 'venom', x: tx, y: ty, radius: def.radius[idx] * areaMul,
        tickDamage: def.tickDamage[idx], life: def.duration[idx], maxLife: def.duration[idx],
        tickTimer: 0.1, color: '#5eff8a',
      });
      g.spawnBurst(tx, ty, '#6aff64', 10, 120);
    },

    castWhirlwind(g, def, idx, areaMul) {
      const p = g.player;
      const r = def.radius[idx] * areaMul;
      const startA = p.facing - Math.PI * 0.8;
      g.vfx.push({ kind: 'slash', x: p.x, y: p.y, r, angle: startA, life: 0.24, maxLife: 0.24, color: '#ff3b6b' });
      let hitCount = 0;
      for (let i = 0; i < g.enemies.length; i++) {
        const e = g.enemies[i];
        if (e.dead) continue;
        const d2 = distSq(p.x, p.y, e.x, e.y);
        if (d2 > (r + e.radius) * (r + e.radius)) continue;
        const { dmg, crit } = Combat.calcDamage(p, def.damage[idx], 'berserker');
        g.damageEnemy(e, dmg, crit, '#ff5277', 'berserker', true);
        const d = Math.sqrt(d2) || 1;
        const kb = def.knockback[idx] * (e.isBoss ? 0.12 : e.isElite ? 0.35 : 1);
        e.vx += ((e.x - p.x) / d) * kb;
        e.vy += ((e.y - p.y) / d) * kb;
        hitCount++;
      }
      if (hitCount > 0) g.addShake(Math.min(5, 1.8 + hitCount * 0.4));
      g.sound.playSlash();
    },

    castEarthSlam(g, def, idx, areaMul) {
      const p = g.player;
      const r = def.radius[idx] * areaMul;
      g.vfx.push({ kind: 'ring', x: p.x, y: p.y, r0: 22, r1: r, life: 0.36, maxLife: 0.36, color: '#ff942e', fill: 'rgba(255,148,46,0.20)' });
      for (let i = 0; i < g.enemies.length; i++) {
        const e = g.enemies[i];
        if (e.dead || distSq(p.x, p.y, e.x, e.y) > (r + e.radius) * (r + e.radius)) continue;
        const { dmg, crit } = Combat.calcDamage(p, def.damage[idx], 'berserker');
        g.damageEnemy(e, dmg, crit, '#ff942e', 'berserker', true);
        if (!e.isBoss) e.stunTimer = Math.max(e.stunTimer, def.stunDur[idx]);
      }
      g.spawnBurst(p.x, p.y, '#ff942e', 16, 210);
      g.addShake(4.2);
      g.sound.playSlam();
    },

    castBloodAxes(g, def, idx, areaMul) {
      const p = g.player;
      const count = def.count[idx];
      const range = def.range[idx] * areaMul;
      for (let i = 0; i < count; i++) {
        const a = p.facing + (Math.PI * 2 * i) / count;
        const { dmg, crit } = Combat.calcDamage(p, def.damage[idx], 'berserker');
        g.projectiles.push({
          kind: 'axe', x: p.x, y: p.y, ox: p.x, oy: p.y,
          angle: a, spin: 0, range, phase: 0,
          radius: 17, dmg, crit, hitIds: new Set(), life: 1.5,
          color: '#ff5277', archetype: 'berserker', lifestealOk: true,
        });
      }
      g.sound.playSlash();
    },

    syncWisps(g, def, idx) {
      const want = def.count[idx];
      while (g.wisps.length < want) {
        g.wisps.push({
          x: g.player.x, y: g.player.y, orbitAngle: Math.random() * Math.PI * 2,
          fireCd: 0.4, novaCd: 3.5 + Math.random() * 1.5,
        });
      }
      if (g.wisps.length > want) g.wisps.length = want;
    },

    deployTurret(g, def, idx) {
      const p = g.player;
      const maxT = def.maxTurrets[idx];
      const ang = Math.random() * Math.PI * 2;
      const dist = 62 + Math.random() * 44;
      const tx = clamp(p.x + Math.cos(ang) * dist, NR.WORLD.margin + 20, NR.WORLD.width - NR.WORLD.margin - 20);
      const ty = clamp(p.y + Math.sin(ang) * dist, NR.WORLD.margin + 20, NR.WORLD.height - NR.WORLD.margin - 20);
      if (g.turrets.length >= maxT) g.turrets.shift();
      g.turrets.push({
        x: tx, y: ty, life: def.duration[idx], maxLife: def.duration[idx],
        fireCd: 0.25, pulseCd: 3.8, levelIdx: idx,
      });
      g.vfx.push({ kind: 'ring', x: tx, y: ty, r0: 6, r1: 44, life: 0.28, maxLife: 0.28, color: '#ffd166' });
      g.sound.playSummonShot();
    },

    updateAegisAura(g, def, idx, dt, areaMul) {
      const p = g.player;
      const r = def.radius[idx] * areaMul;
      p.auraRadius = r;
      p.auraTick = (p.auraTick || 0) - dt;
      if (p.auraTick <= 0) {
        p.auraTick = 0.45;
        for (let i = 0; i < g.enemies.length; i++) {
          const e = g.enemies[i];
          if (e.dead || distSq(p.x, p.y, e.x, e.y) > (r + e.radius) * (r + e.radius)) continue;
          const { dmg, crit } = Combat.calcDamage(p, def.burnDps[idx] * 0.45, 'summoner');
          g.damageEnemy(e, dmg, crit, '#5ef2d6', 'summoner');
        }
      }
      p.auraHealCd = (p.auraHealCd || 5.5) - dt;
      if (p.auraHealCd <= 0) {
        p.auraHealCd = 5.5;
        const heal = def.shieldHeal[idx];
        if (p.hp < p.stats.maxHp) {
          p.hp = Math.min(p.stats.maxHp, p.hp + heal);
          g.spawnFloatText(p.x, p.y - 24, '+' + heal, '#5ef2d6', false);
        }
        g.vfx.push({ kind: 'ring', x: p.x, y: p.y, r0: 14, r1: r, life: 0.35, maxLife: 0.35, color: '#5ef2d6' });
      }
    },

    updateSummons(g, dt, areaMul) {
      const p = g.player;
      const auraLv = p.skills.aegis_aura || 0;
      const auraBuff = auraLv ? NR.SKILLS.aegis_aura.summonBuff[auraLv - 1] : 0;
      const rateMul = Combat.effectiveAttackSpeed(p) * (1 + auraBuff);

      const wispLv = p.skills.spirit_wisp || 0;
      if (wispLv) {
        const def = NR.SKILLS.spirit_wisp;
        const idx = clamp(wispLv - 1, 0, 4);
        for (let i = 0; i < g.wisps.length; i++) {
          const w = g.wisps[i];
          w.orbitAngle += dt * 1.9;
          const slotA = w.orbitAngle + (i * Math.PI * 2) / Math.max(1, g.wisps.length);
          const tx = p.x + Math.cos(slotA) * 62;
          const ty = p.y + Math.sin(slotA) * 62;
          w.x += (tx - w.x) * Math.min(1, dt * 8);
          w.y += (ty - w.y) * Math.min(1, dt * 8);

          w.fireCd -= dt * rateMul;
          if (w.fireCd <= 0) {
            const target = Combat.nearestEnemy(g, w.x, w.y, 420);
            if (target) {
              w.fireCd = def.fireRate[idx];
              const a = Math.atan2(target.y - w.y, target.x - w.x);
              const { dmg, crit } = Combat.calcDamage(p, def.damage[idx], 'summoner');
              g.projectiles.push({
                kind: 'spirit', x: w.x, y: w.y, vx: Math.cos(a) * 510, vy: Math.sin(a) * 510,
                angle: a, radius: 8, dmg, crit, pierce: 0, hitIds: new Set(), life: 1.0,
                color: '#34f5a8', archetype: 'summoner',
              });
              g.sound.playSummonShot();
            } else {
              w.fireCd = 0.2;
            }
          }

          w.novaCd -= dt * rateMul;
          if (w.novaCd <= 0) {
            const near = Combat.nearestEnemy(g, w.x, w.y, 260);
            if (near) {
              w.novaCd = 5.0;
              const nr = 76 * areaMul;
              g.vfx.push({ kind: 'ring', x: near.x, y: near.y, r0: 8, r1: nr, life: 0.3, maxLife: 0.3, color: '#34f5a8', fill: 'rgba(52,245,168,0.18)' });
              for (let j = 0; j < g.enemies.length; j++) {
                const e = g.enemies[j];
                if (!e.dead && distSq(near.x, near.y, e.x, e.y) <= (nr + e.radius) * (nr + e.radius)) {
                  const { dmg, crit } = Combat.calcDamage(p, def.novaDmg[idx], 'summoner');
                  g.damageEnemy(e, dmg, crit, '#34f5a8', 'summoner');
                }
              }
            } else {
              w.novaCd = 0.5;
            }
          }
        }
      }

      const turDef = NR.SKILLS.arcane_turret;
      for (let i = g.turrets.length - 1; i >= 0; i--) {
        const t = g.turrets[i];
        t.life -= dt;
        if (t.life <= 0) { g.turrets.splice(i, 1); continue; }
        const idx = t.levelIdx;
        t.fireCd -= dt * rateMul;
        if (t.fireCd <= 0) {
          const target = Combat.nearestEnemy(g, t.x, t.y, 440);
          if (target) {
            t.fireCd = turDef.fireRate[idx];
            const a = Math.atan2(target.y - t.y, target.x - t.x);
            const { dmg, crit } = Combat.calcDamage(p, turDef.damage[idx], 'summoner');
            g.projectiles.push({
              kind: 'turret', x: t.x, y: t.y, vx: Math.cos(a) * 620, vy: Math.sin(a) * 620,
              angle: a, radius: 7, dmg, crit, pierce: 1, hitIds: new Set(), life: 0.9,
              color: '#ffd166', archetype: 'summoner',
            });
            g.sound.playSummonShot();
          } else {
            t.fireCd = 0.2;
          }
        }
        t.pulseCd -= dt;
        if (t.pulseCd <= 0) {
          t.pulseCd = 3.8;
          const pr = 90 * areaMul;
          g.vfx.push({ kind: 'ring', x: t.x, y: t.y, r0: 10, r1: pr, life: 0.3, maxLife: 0.3, color: '#ffd166' });
          for (let j = 0; j < g.enemies.length; j++) {
            const e = g.enemies[j];
            if (!e.dead && distSq(t.x, t.y, e.x, e.y) <= (pr + e.radius) * (pr + e.radius)) {
              const { dmg, crit } = Combat.calcDamage(p, turDef.damage[idx] * 1.4, 'summoner');
              g.damageEnemy(e, dmg, crit, '#ffd166', 'summoner');
            }
          }
        }
      }
    },

    updateEnemySkill(g, e, dt, dmgScale) {
      const p = g.player;
      const def = NR.ENEMIES[e.type];
      if (!def.skillCd) return;
      e.skillCd -= dt;
      if (e.skillCd > 0) return;

      const d2 = distSq(e.x, e.y, p.x, p.y);

      if (e.type === 'frost_mage' && d2 < 420 * 420) {
        e.skillCd = def.skillCd;
        g.telegraphs.push({
          kind: 'frost_circle', x: p.x, y: p.y, radius: def.skillRadius,
          elapsed: 0, duration: def.skillWindup, dmg: Math.round(def.skillDmg * dmgScale),
          freezeDur: def.freezeDur, color: '#38e8ff', ownerId: e.id,
        });
        g.sound.playWarn();
      } else if (e.type === 'venom_spitter' && d2 < 450 * 450) {
        e.skillCd = def.skillCd;
        const leadX = clamp(p.x + p.vx * 0.22, NR.WORLD.margin + 40, NR.WORLD.width - NR.WORLD.margin - 40);
        const leadY = clamp(p.y + p.vy * 0.22, NR.WORLD.margin + 40, NR.WORLD.height - NR.WORLD.margin - 40);
        g.telegraphs.push({
          kind: 'venom_drop', x: leadX, y: leadY, radius: def.poolRadius,
          elapsed: 0, duration: def.skillWindup, poolDur: def.poolDur,
          poolDps: Math.round(def.poolDps * dmgScale), color: '#7dff4d', ownerId: e.id,
        });
        g.sound.playWarn();
      } else if (e.type === 'slow_weaver' && d2 < 340 * 340) {
        e.skillCd = def.skillCd;
        const ang = Math.atan2(p.y - e.y, p.x - e.x);
        g.telegraphs.push({
          kind: 'slow_cone', x: e.x, y: e.y, angle: ang, arc: def.coneArc, range: def.coneRange,
          elapsed: 0, duration: def.skillWindup, dmg: Math.round(def.skillDmg * dmgScale),
          slowDur: def.slowDur, color: '#e843ff', ownerId: e.id,
        });
        g.sound.playWarn();
      } else if (e.type === 'elite_charger' && d2 < 480 * 480) {
        e.skillCd = def.skillCd;
        const ang = Math.atan2(p.y - e.y, p.x - e.x);
        e.windupTimer = def.skillWindup;
        g.telegraphs.push({
          kind: 'charge_line', x: e.x, y: e.y, angle: ang, length: def.chargeDist, width: def.chargeWidth,
          elapsed: 0, duration: def.skillWindup, dmg: Math.round(def.chargeDmg * dmgScale),
          speed: def.chargeSpeed, color: '#ff2e55', ownerId: e.id,
        });
        g.sound.playWarn();
      } else if (e.isBoss) {
        Combat.castBossSkill(g, e, dmgScale);
      }
    },

    castBossSkill(g, e, dmgScale) {
      const p = g.player;
      const isFinal = e.type === 'boss_sovereign';
      e.bossPhase = ((e.bossPhase || 0) + 1) % (isFinal ? 4 : 3);
      e.skillCd = isFinal ? 2.6 : 3.0;
      const ang = Math.atan2(p.y - e.y, p.x - e.x);

      if (e.bossPhase === 0) {
        // Red laser charge line
        e.windupTimer = 0.95;
        g.telegraphs.push({
          kind: 'charge_line', x: e.x, y: e.y, angle: ang, length: 420, width: 64,
          elapsed: 0, duration: 0.95, dmg: Math.round(28 * dmgScale),
          speed: 700, color: '#ff2e55', ownerId: e.id,
        });
        if (isFinal) {
          // Cross laser beams
          g.telegraphs.push({
            kind: 'beam_line', x: e.x, y: e.y, angle: ang + Math.PI * 0.5, length: 460, width: 42,
            elapsed: 0, duration: 1.05, dmg: Math.round(22 * dmgScale), color: '#ff2e55', ownerId: e.id,
          });
        }
      } else if (e.bossPhase === 1) {
        // Ring shockwave
        g.telegraphs.push({
          kind: 'ring_shock', x: e.x, y: e.y, innerR: 78, outerR: 220,
          elapsed: 0, duration: 1.15, dmg: Math.round(25 * dmgScale), color: '#ff4d8d', ownerId: e.id,
        });
      } else if (e.bossPhase === 2) {
        // Elemental barrage (frost + venom circles)
        const count = isFinal ? 4 : 3;
        for (let i = 0; i < count; i++) {
          const oa = (Math.PI * 2 * i) / count + Math.random() * 0.5;
          const dist = i === 0 ? 0 : 95 + Math.random() * 55;
          const tx = clamp(p.x + Math.cos(oa) * dist, NR.WORLD.margin + 50, NR.WORLD.width - NR.WORLD.margin - 50);
          const ty = clamp(p.y + Math.sin(oa) * dist, NR.WORLD.margin + 50, NR.WORLD.height - NR.WORLD.margin - 50);
          if (i % 2 === 0) {
            g.telegraphs.push({
              kind: 'frost_circle', x: tx, y: ty, radius: 74, elapsed: 0, duration: 1.15,
              dmg: Math.round(18 * dmgScale), freezeDur: 0.9, color: '#38e8ff', ownerId: e.id,
            });
          } else {
            g.telegraphs.push({
              kind: 'venom_drop', x: tx, y: ty, radius: 74, elapsed: 0, duration: 1.1,
              poolDur: 4.0, poolDps: Math.round(15 * dmgScale), color: '#7dff4d', ownerId: e.id,
            });
          }
        }
      } else {
        // Final boss minion pulse + slow cone
        g.telegraphs.push({
          kind: 'slow_cone', x: e.x, y: e.y, angle: ang, arc: 1.25, range: 260,
          elapsed: 0, duration: 1.0, dmg: Math.round(20 * dmgScale), slowDur: 2.0, color: '#e843ff', ownerId: e.id,
        });
        for (let k = 0; k < 3; k++) {
          const sa = (Math.PI * 2 * k) / 3;
          g.spawnEnemyAt('swarmer', e.x + Math.cos(sa) * 70, e.y + Math.sin(sa) * 70);
        }
      }
      g.sound.playWarn();
    },

    resolveTelegraph(g, tel) {
      const p = g.player;
      if (tel.kind === 'frost_circle') {
        g.vfx.push({ kind: 'ring', x: tel.x, y: tel.y, r0: 12, r1: tel.radius, life: 0.32, maxLife: 0.32, color: '#38e8ff', fill: 'rgba(56,232,255,0.28)' });
        g.spawnBurst(tel.x, tel.y, '#38e8ff', 14, 170);
        if (distSq(p.x, p.y, tel.x, tel.y) <= (tel.radius + p.radius * 0.7) ** 2) {
          g.hurtPlayer(tel.dmg);
          p.freezeTimer = Math.max(p.freezeTimer, tel.freezeDur);
          g.spawnFloatText(p.x, p.y - 34, g.t('status_frozen'), '#38e8ff', true);
          g.sound.playFreeze();
        }
      } else if (tel.kind === 'venom_drop') {
        g.hazards.push({
          kind: 'poison_pool', x: tel.x, y: tel.y, radius: tel.radius,
          life: tel.poolDur, maxLife: tel.poolDur, dps: tel.poolDps, tick: 0.15,
        });
        g.spawnBurst(tel.x, tel.y, '#7dff4d', 12, 130);
      } else if (tel.kind === 'slow_cone') {
        g.vfx.push({ kind: 'cone_flash', x: tel.x, y: tel.y, angle: tel.angle, arc: tel.arc, range: tel.range, life: 0.25, maxLife: 0.25, color: '#e843ff' });
        const dx = p.x - tel.x, dy = p.y - tel.y;
        const d = Math.hypot(dx, dy);
        if (d <= tel.range + p.radius * 0.6 && Math.abs(angleDiff(Math.atan2(dy, dx), tel.angle)) <= tel.arc * 0.5) {
          g.hurtPlayer(tel.dmg);
          p.slowTimer = Math.max(p.slowTimer, tel.slowDur);
          g.spawnFloatText(p.x, p.y - 34, g.t('status_slowed'), '#e843ff', true);
        }
      } else if (tel.kind === 'charge_line') {
        const owner = g.enemies.find(e => !e.dead && e.id === tel.ownerId);
        if (owner) {
          owner.chargeVx = Math.cos(tel.angle) * tel.speed;
          owner.chargeVy = Math.sin(tel.angle) * tel.speed;
          owner.chargeTimer = tel.length / tel.speed;
          owner.chargeDmg = tel.dmg;
          owner.windupTimer = 0;
        }
      } else if (tel.kind === 'beam_line') {
        g.vfx.push({ kind: 'beam', x: tel.x, y: tel.y, angle: tel.angle, length: tel.length, width: tel.width, life: 0.24, maxLife: 0.24, color: '#ff2e55' });
        const dx = p.x - tel.x, dy = p.y - tel.y;
        const ca = Math.cos(tel.angle), sa = Math.sin(tel.angle);
        const along = dx * ca + dy * sa;
        const perp = Math.abs(-dx * sa + dy * ca);
        if (along >= -20 && along <= tel.length && perp <= tel.width * 0.5 + p.radius * 0.5) {
          g.hurtPlayer(tel.dmg);
        }
      } else if (tel.kind === 'ring_shock') {
        g.vfx.push({ kind: 'ring', x: tel.x, y: tel.y, r0: tel.innerR, r1: tel.outerR, life: 0.35, maxLife: 0.35, color: '#ff4d8d', fill: 'rgba(255,77,141,0.22)' });
        g.addShake(5.5);
        g.sound.playSlam();
        const d = Math.hypot(p.x - tel.x, p.y - tel.y);
        if (d >= tel.innerR - p.radius * 0.4 && d <= tel.outerR + p.radius * 0.5) {
          g.hurtPlayer(tel.dmg);
        }
      }
    },
  };

  NR.Combat = Combat;
})(window);
