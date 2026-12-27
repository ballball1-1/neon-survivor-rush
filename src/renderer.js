/* src/renderer.js — Dark-fantasy painterly sprite & cinematic VFX renderer for 暗夜无双 */
(function (root) {
  'use strict';

  const NR = (root.NR = root.NR || {});

  const ASSET_MANIFEST = {
    'hero-elementalist': 'assets/hero-elementalist.webp',
    'hero-summoner': 'assets/hero-summoner.webp',
    'hero-berserker': 'assets/hero-berserker.webp',
    'summon-wisp': 'assets/summon-wisp.webp',
    'summon-turret': 'assets/summon-turret.webp',
    'enemy-imp': 'assets/enemy-imp.webp',
    'enemy-frost': 'assets/enemy-frost.webp',
    'enemy-venom': 'assets/enemy-venom.webp',
    'enemy-weaver': 'assets/enemy-weaver.webp',
    'enemy-elite': 'assets/enemy-elite.webp',
    'boss-rift': 'assets/boss-rift.webp',
    'boss-sovereign': 'assets/boss-sovereign.webp',
    'arena-floor': 'assets/arena-floor.webp',
  };

  const ENEMY_SPRITES = {
    imp: { key: 'enemy-imp', size: 58, hover: false },
    swarmer: { key: 'enemy-imp', size: 46, hover: true },
    brute: { key: 'enemy-elite', size: 78, hover: false },
    frost_mage: { key: 'enemy-frost', size: 64, hover: false },
    venom_spitter: { key: 'enemy-venom', size: 64, hover: false },
    slow_weaver: { key: 'enemy-weaver', size: 68, hover: true },
    elite_charger: { key: 'enemy-elite', size: 96, hover: false },
    boss_warden: { key: 'boss-rift', size: 152, hover: false },
    boss_sovereign: { key: 'boss-sovereign', size: 172, hover: true },
  };

  function makeAmbientMotes(count) {
    const out = [];
    for (let i = 0; i < count; i++) {
      out.push({
        x: Math.random() * NR.WORLD.width,
        y: Math.random() * NR.WORLD.height,
        s: 1.3 + Math.random() * 2.2,
        sp: 8 + Math.random() * 18,
        ph: Math.random() * Math.PI * 2,
        c: i % 3 === 0 ? '#ff9d47' : i % 3 === 1 ? '#52e3ff' : '#a97bff',
      });
    }
    return out;
  }

  class GameRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.w = 390;
      this.h = 844;
      this.dpr = 1;
      this.scale = 1;
      this.sprites = Object.create(null);
      this.whiteCache = Object.create(null);
      this.tintCache = Object.create(null);
      this.floorPattern = null;
      this.motes = makeAmbientMotes(54);
      this.loadAssets();
    }

    loadAssets() {
      for (const key in ASSET_MANIFEST) {
        const img = new Image();
        img.decoding = 'async';
        img.src = ASSET_MANIFEST[key];
        this.sprites[key] = img;
      }
    }

    getReadySprite(key) {
      const img = this.sprites[key];
      return img && img.complete && img.naturalWidth > 0 ? img : null;
    }

    getWhiteSilhouette(key) {
      if (this.whiteCache[key]) return this.whiteCache[key];
      const img = this.getReadySprite(key);
      if (!img) return null;
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = '#ffffff';
      x.fillRect(0, 0, c.width, c.height);
      this.whiteCache[key] = c;
      return c;
    }

    getTintedSilhouette(key, color) {
      const ck = key + '|' + color;
      if (this.tintCache[ck]) return this.tintCache[ck];
      const img = this.getReadySprite(key);
      if (!img) return null;
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = color;
      x.fillRect(0, 0, c.width, c.height);
      this.tintCache[ck] = c;
      return c;
    }

    resize(w, h) {
      this.w = Math.max(240, Math.round(w));
      this.h = Math.max(240, Math.round(h));
      this.baseDpr = Math.min(1.5, root.devicePixelRatio || 1);
      if (!this.qualityScale) this.qualityScale = 1;
      this.applyCanvasSize();
      const minDim = Math.min(this.w, this.h);
      this.scale = Math.max(0.72, Math.min(1.16, minDim / 520));
    }

    applyCanvasSize() {
      this.dpr = Math.max(0.75, Math.min(1.5, (this.baseDpr || 1) * (this.qualityScale || 1)));
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      // Cache vignette gradient on resize instead of rebuilding every frame
      const vig = this.ctx.createRadialGradient(
        this.w * 0.5, this.h * 0.5, Math.min(this.w, this.h) * 0.30,
        this.w * 0.5, this.h * 0.5, Math.max(this.w, this.h) * 0.75
      );
      vig.addColorStop(0, 'rgba(6,8,19,0)');
      vig.addColorStop(1, 'rgba(3,4,12,0.58)');
      this.vigGrad = vig;
    }

    adaptQuality(frameMs) {
      this.avgFrameMs = this.avgFrameMs ? (this.avgFrameMs * 0.85 + frameMs * 0.15) : frameMs;
      const now = performance.now();
      if (now - (this.lastAdaptAt || 0) < 600) return;
      if (this.avgFrameMs > 28 && this.qualityScale > 0.65) {
        this.qualityScale = Math.max(0.65, this.qualityScale - 0.15);
        this.lastAdaptAt = now;
        this.applyCanvasSize();
      } else if (this.avgFrameMs < 15 && this.qualityScale < 1) {
        this.qualityScale = Math.min(1, this.qualityScale + 0.1);
        this.lastAdaptAt = now;
        this.applyCanvasSize();
      }
    }

    render(g) {
      const ctx = this.ctx;
      const w = this.w, h = this.h;
      ctx.save();
      ctx.scale(this.dpr, this.dpr);
      ctx.fillStyle = '#060813';
      ctx.fillRect(0, 0, w, h);

      const shakeX = g.shake > 0 ? (Math.random() - 0.5) * g.shake * 2 : 0;
      const shakeY = g.shake > 0 ? (Math.random() - 0.5) * g.shake * 2 : 0;

      ctx.save();
      ctx.translate(w * 0.5 + shakeX, h * 0.5 + shakeY);
      ctx.scale(this.scale, this.scale);
      ctx.translate(-g.camX, -g.camY);

      this.drawArena(ctx, g);
      this.drawScorches(ctx, g);
      this.drawZones(ctx, g);
      this.drawTelegraphs(ctx, g);
      this.drawPickups(ctx, g);
      this.drawAfterimages(ctx, g);
      this.drawSummons(ctx, g);
      this.drawEnemies(ctx, g);
      this.drawPlayer(ctx, g);
      this.drawProjectiles(ctx, g);
      this.drawVfx(ctx, g);
      this.drawParticles(ctx, g);
      this.drawAmbientMotes(ctx, g);
      this.drawFloats(ctx, g);

      ctx.restore();

      // Cached atmospheric dark-fantasy vignette
      if (this.vigGrad) {
        ctx.fillStyle = this.vigGrad;
        ctx.fillRect(0, 0, w, h);
      }

      if (g.player.hurtFlash > 0) {
        ctx.fillStyle = `rgba(255,36,78,${(g.player.hurtFlash / 0.22) * 0.26})`;
        ctx.fillRect(0, 0, w, h);
      } else if (g.player.freezeTimer > 0) {
        ctx.fillStyle = 'rgba(56,232,255,0.16)';
        ctx.fillRect(0, 0, w, h);
      }

      if (g.mode === 'human' && g.stick.active && g.phase === 'play') {
        this.drawJoystick(ctx, g.stick);
      } else if (g.mode === 'ai' && g.demoTouch.active && !g.hideDemoHud) {
        this.drawDemoDot(ctx, g, w, h);
      }

      if (g.banner.timer > 0 && !g.hideDemoHud) this.drawBanner(ctx, g.banner, w, h);
      ctx.restore();
    }

    drawArena(ctx, g) {
      const W = NR.WORLD.width, H = NR.WORLD.height, m = NR.WORLD.margin;
      const floorImg = this.getReadySprite('arena-floor');
      if (floorImg) {
        if (!this.floorPattern) this.floorPattern = ctx.createPattern(floorImg, 'repeat');
        ctx.save();
        ctx.scale(0.65, 0.65);
        ctx.fillStyle = this.floorPattern;
        ctx.fillRect(0, 0, W / 0.65, H / 0.65);
        ctx.restore();
        // Subtle moody indigo atmospheric wash for readability
        ctx.fillStyle = 'rgba(8, 12, 28, 0.22)';
        ctx.fillRect(0, 0, W, H);
      } else {
        const bg = ctx.createRadialGradient(W * 0.5, H * 0.5, 80, W * 0.5, H * 0.5, W * 0.65);
        bg.addColorStop(0, '#141c38');
        bg.addColorStop(1, '#070a18');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);
      }

      // Grand central arena carved arcane circle
      const cx = W * 0.5, cy = H * 0.5;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(g.time * 0.05);
      ctx.strokeStyle = 'rgba(66, 200, 255, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, 220, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 240, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(218, 174, 88, 0.13)';
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6;
        const x = Math.cos(a) * 220, y = Math.sin(a) * 220;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.stroke();
      ctx.restore();

      // Gilded-crimson arcane boundary barrier (fast dual-stroke glow, zero CPU shadowBlur)
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 59, 107, 0.28)';
      ctx.lineWidth = 10;
      ctx.strokeRect(m, m, W - m * 2, H - m * 2);
      ctx.strokeStyle = '#ff4676';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(m, m, W - m * 2, H - m * 2);
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(m - 6, m - 6, W - (m - 6) * 2, H - (m - 6) * 2);
      ctx.restore();
    }

    drawScorches(ctx, g) {
      if (!g.scorches) return;
      for (let i = 0; i < g.scorches.length; i++) {
        const s = g.scorches[i];
        const a = Math.min(1, s.life / 1.2);
        const grad = ctx.createRadialGradient(s.x, s.y, 4, s.x, s.y, s.r);
        grad.addColorStop(0, `rgba(12, 6, 4, ${0.58 * a})`);
        grad.addColorStop(0.55, `rgba(255, 92, 24, ${0.18 * a})`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
      }
    }

    drawMagicCircle(ctx, x, y, r, color, rot, alpha, points) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.stroke();
      // Inscribed arcane star
      const n = points || 6;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a1 = (Math.PI * 2 * i) / n;
        const a2 = (Math.PI * 2 * ((i + 2) % n)) / n;
        ctx.moveTo(Math.cos(a1) * r * 0.78, Math.sin(a1) * r * 0.78);
        ctx.lineTo(Math.cos(a2) * r * 0.78, Math.sin(a2) * r * 0.78);
      }
      ctx.stroke();
      // Outer rune ticks
      for (let i = 0; i < 12; i++) {
        const a = (Math.PI * 2 * i) / 12;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.84, Math.sin(a) * r * 0.84);
        ctx.lineTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawZones(ctx, g) {
      for (let i = 0; i < g.friendlyZones.length; i++) {
        const z = g.friendlyZones[i];
        const alpha = Math.min(1, z.life * 1.3);
        const gr = ctx.createRadialGradient(z.x, z.y, 4, z.x, z.y, z.radius);
        gr.addColorStop(0, `rgba(90, 255, 130, ${0.34 * alpha})`);
        gr.addColorStop(1, `rgba(34, 180, 90, ${0.06 * alpha})`);
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2); ctx.fill();
        this.drawMagicCircle(ctx, z.x, z.y, z.radius, '#5eff8a', g.time * 0.7, 0.55 * alpha, 5);
      }

      // Enemy poison pools (glowing bubbling emerald-lime acid puddle)
      for (let i = 0; i < g.hazards.length; i++) {
        const h = g.hazards[i];
        const alpha = Math.min(1, h.life * 1.1);
        ctx.save();
        const gr = ctx.createRadialGradient(h.x, h.y, 6, h.x, h.y, h.radius);
        gr.addColorStop(0, `rgba(154, 255, 74, ${0.42 * alpha})`);
        gr.addColorStop(0.75, `rgba(88, 224, 52, ${0.26 * alpha})`);
        gr.addColorStop(1, 'rgba(40, 120, 20, 0)');
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(162, 255, 92, ${0.88 * alpha})`;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([8, 5]);
        ctx.beginPath(); ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        for (let b = 0; b < 5; b++) {
          const phase = (g.time * 1.5 + b * 0.43 + i) % 1;
          const ba = b * 1.35 + i;
          const dist = h.radius * (0.2 + (b % 3) * 0.22);
          ctx.strokeStyle = `rgba(210, 255, 140, ${(1 - phase) * 0.75 * alpha})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(h.x + Math.cos(ba) * dist, h.y + Math.sin(ba) * dist, 3 + phase * 7, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    drawTelegraphs(ctx, g) {
      for (let i = 0; i < g.telegraphs.length; i++) {
        const t = g.telegraphs[i];
        const p = Math.min(1, t.elapsed / Math.max(0.01, t.duration));
        const urgent = p > 0.8;
        ctx.save();

        if (t.kind === 'frost_circle' || t.kind === 'venom_drop') {
          const isFrost = t.kind === 'frost_circle';
          const col = isFrost ? '#42ecff' : '#8cff4d';
          const rgb = isFrost ? '66,236,255' : '140,255,77';
          ctx.fillStyle = `rgba(${rgb}, ${0.14 + p * 0.16})`;
          ctx.beginPath(); ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = `rgba(${rgb}, ${0.26 + p * 0.28})`;
          ctx.beginPath(); ctx.arc(t.x, t.y, t.radius * p, 0, Math.PI * 2); ctx.fill();
          this.drawMagicCircle(ctx, t.x, t.y, t.radius, urgent ? '#ffffff' : col, g.time * (isFrost ? 1.8 : -1.4), 0.85, isFrost ? 6 : 5);
        } else if (t.kind === 'slow_cone') {
          const half = t.arc * 0.5;
          ctx.fillStyle = `rgba(220, 70, 255, ${0.16 + p * 0.18})`;
          ctx.beginPath();
          ctx.moveTo(t.x, t.y);
          ctx.arc(t.x, t.y, t.range, t.angle - half, t.angle + half);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = `rgba(238, 100, 255, ${0.28 + p * 0.24})`;
          ctx.beginPath();
          ctx.moveTo(t.x, t.y);
          ctx.arc(t.x, t.y, t.range * p, t.angle - half, t.angle + half);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = urgent ? '#ffffff' : '#ee6aff';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(t.x, t.y);
          ctx.arc(t.x, t.y, t.range, t.angle - half, t.angle + half);
          ctx.closePath(); ctx.stroke();
        } else if (t.kind === 'charge_line' || t.kind === 'beam_line') {
          ctx.translate(t.x, t.y);
          ctx.rotate(t.angle);
          const hw = t.width * 0.5;
          ctx.fillStyle = `rgba(255, 38, 78, ${0.16 + p * 0.24})`;
          ctx.fillRect(0, -hw, t.length, t.width);
          // Glowing central crimson laser core
          ctx.fillStyle = `rgba(255, 82, 112, ${0.38 + p * 0.45})`;
          ctx.fillRect(0, -hw * p, t.length, t.width * p);
          // Scrolling danger chevrons
          ctx.strokeStyle = `rgba(255, 224, 170, ${0.55 + p * 0.4})`;
          ctx.lineWidth = 2;
          const off = (g.time * 180) % 42;
          for (let cx = off; cx < t.length - 16; cx += 42) {
            ctx.beginPath();
            ctx.moveTo(cx, -hw * 0.55); ctx.lineTo(cx + 12, 0); ctx.lineTo(cx, hw * 0.55);
            ctx.stroke();
          }
          ctx.strokeStyle = urgent ? '#ffffff' : '#ff345e';
          ctx.lineWidth = 3;
          ctx.strokeRect(0, -hw, t.length, t.width);
        } else if (t.kind === 'ring_shock') {
          ctx.fillStyle = `rgba(255, 64, 128, ${0.16 + p * 0.26})`;
          ctx.beginPath();
          ctx.arc(t.x, t.y, t.outerR, 0, Math.PI * 2);
          ctx.arc(t.x, t.y, t.innerR, 0, Math.PI * 2, true);
          ctx.fill();
          this.drawMagicCircle(ctx, t.x, t.y, t.outerR, '#ff467e', -g.time * 1.1, 0.85, 8);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(t.x, t.y, t.innerR + (t.outerR - t.innerR) * p, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    drawPickups(ctx, g) {
      for (let i = 0; i < g.pickups.length; i++) {
        const pk = g.pickups[i];
        const bob = Math.sin(g.time * 6 + i) * 2.5;
        ctx.save();
        ctx.translate(pk.x, pk.y + bob);
        if (pk.kind === 'xp') {
          ctx.fillStyle = 'rgba(56, 232, 255, 0.28)';
          ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#4aeaff';
          ctx.beginPath();
          ctx.moveTo(0, -7); ctx.lineTo(5, 0); ctx.lineTo(0, 7); ctx.lineTo(-5, 0);
          ctx.closePath(); ctx.fill();
        } else if (pk.kind === 'gold') {
          ctx.fillStyle = 'rgba(255, 183, 3, 0.28)';
          ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffd166';
          ctx.strokeStyle = '#fff5cc';
          ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.arc(0, 0, 5.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else {
          ctx.fillStyle = 'rgba(52, 245, 168, 0.28)';
          ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#4bff9e';
          ctx.fillRect(-6, -2.5, 12, 5);
          ctx.fillRect(-2.5, -6, 5, 12);
        }
        ctx.restore();
      }
    }

    drawAfterimages(ctx, g) {
      for (let i = 0; i < g.afterimages.length; i++) {
        const a = g.afterimages[i];
        const alpha = (a.life / a.maxLife) * 0.5;
        const spec = a.enemyType ? ENEMY_SPRITES[a.enemyType] : null;
        const key = a.sprite || (spec && spec.key);
        const drawSize = a.drawSize || (spec ? spec.size : a.r * 2.2);
        const sil = key ? this.getTintedSilhouette(key, a.color || '#ff2e55') : null;
        ctx.save();
        ctx.translate(a.x, a.y);
        ctx.globalAlpha = alpha;
        if (sil) {
          if (a.flip) ctx.scale(-1, 1);
          ctx.drawImage(sil, -drawSize * 0.5, -drawSize * 0.54, drawSize, drawSize);
        } else {
          ctx.fillStyle = a.color || '#ff2e55';
          ctx.beginPath(); ctx.arc(0, 0, a.r * 0.85, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
    }

    drawSummons(ctx, g) {
      const p = g.player;
      if (p.skills.aegis_aura && p.auraRadius > 0) {
        this.drawMagicCircle(ctx, p.x, p.y, p.auraRadius, '#38f5b2', -g.time * 0.55, 0.42, 6);
      }

      const wispImg = this.getReadySprite('summon-wisp');
      for (let i = 0; i < g.wisps.length; i++) {
        const w = g.wisps[i];
        const bob = Math.sin(g.time * 6 + i * 2) * 4;
        ctx.save();
        ctx.translate(w.x, w.y + bob);
        // Emerald ground glow
        const wg = ctx.createRadialGradient(0, 4, 2, 0, 4, 24);
        wg.addColorStop(0, 'rgba(52, 245, 168, 0.48)');
        wg.addColorStop(1, 'rgba(52, 245, 168, 0)');
        ctx.fillStyle = wg;
        ctx.beginPath(); ctx.arc(0, 4, 24, 0, Math.PI * 2); ctx.fill();
        if (wispImg) {
          ctx.drawImage(wispImg, -21, -24, 42, 42);
        } else {
          ctx.fillStyle = '#34f5a8';
          ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }

      const turretImg = this.getReadySprite('summon-turret');
      for (let i = 0; i < g.turrets.length; i++) {
        const t = g.turrets[i];
        const bob = Math.sin(g.time * 4 + i) * 3;
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath(); ctx.ellipse(0, 16, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
        this.drawMagicCircle(ctx, 0, 12, 22, '#ffd166', g.time * 1.4, 0.52, 4);
        if (turretImg) {
          ctx.drawImage(turretImg, -25, -30 + bob, 50, 50);
        } else {
          ctx.strokeStyle = '#ffd166';
          ctx.lineWidth = 2.4;
          ctx.strokeRect(-11, -11, 22, 22);
        }
        ctx.restore();
      }
    }

    drawEnemies(ctx, g) {
      // Depth-sort enemies by Y so 3/4 painterly sprites overlap naturally!
      const sorted = g.enemies.slice().sort((a, b) => a.y - b.y);
      for (let i = 0; i < sorted.length; i++) {
        const e = sorted[i];
        const def = NR.ENEMIES[e.type];
        const spec = ENEMY_SPRITES[e.type] || { key: 'enemy-imp', size: e.radius * 3.2, hover: false };
        const img = this.getReadySprite(spec.key);
        const size = spec.size;

        ctx.save();
        ctx.translate(e.x, e.y);

        // Soft contact shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.beginPath();
        ctx.ellipse(0, size * 0.32, size * 0.30, size * 0.12, 0, 0, Math.PI * 2);
        ctx.fill();

        // Boss & Elite menacing magic aura underneath
        if (e.isBoss) {
          this.drawMagicCircle(ctx, 0, size * 0.2, size * 0.44, def.color, g.time * 0.8, 0.72, 8);
        } else if (e.isElite) {
          this.drawMagicCircle(ctx, 0, size * 0.22, size * 0.42, '#ff3b5c', -g.time * 1.3, 0.62, 6);
        }

        // Organic bounce / hover + horizontal flip toward player
        const flip = (g.player.x < e.x);
        const bounce = spec.hover
          ? Math.sin(g.time * 5 + e.anim) * 4.5
          : -Math.abs(Math.sin(g.time * 7 + e.anim)) * 3.5;
        const sq = spec.hover ? 0 : Math.sin(g.time * 14 + e.anim * 2) * 0.035;

        ctx.save();
        ctx.translate(0, bounce);
        ctx.scale((flip ? -1 : 1) * (1 + sq), 1 - sq);

        if (img) {
          ctx.drawImage(img, -size * 0.5, -size * 0.58, size, size);
          if (e.hitFlash > 0) {
            const wSil = this.getWhiteSilhouette(spec.key);
            if (wSil) {
              ctx.globalAlpha = Math.min(0.85, e.hitFlash / 0.075);
              ctx.drawImage(wSil, -size * 0.5, -size * 0.58, size, size);
              ctx.globalAlpha = 1;
            }
          } else if (e.chillTimer > 0) {
            const cSil = this.getTintedSilhouette(spec.key, '#6ef2ff');
            if (cSil) {
              ctx.globalAlpha = 0.36;
              ctx.drawImage(cSil, -size * 0.5, -size * 0.58, size, size);
              ctx.globalAlpha = 1;
            }
          }
        } else {
          ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : def.color;
          ctx.beginPath(); ctx.arc(0, 0, e.radius, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();

        // Crisp mini HP bar for elites or damaged monsters
        if (e.isElite || (!e.isBoss && e.hp < e.maxHp)) {
          const bw = e.isElite ? 58 : 32;
          const bh = e.isElite ? 5 : 3.5;
          const by = -size * 0.56 - 6;
          ctx.fillStyle = 'rgba(5, 7, 16, 0.8)';
          ctx.fillRect(-bw * 0.5 - 1, by - 1, bw + 2, bh + 2);
          ctx.fillStyle = e.isElite ? '#ffbd3d' : '#ff4676';
          ctx.fillRect(-bw * 0.5, by, bw * Math.max(0, e.hp / e.maxHp), bh);
        }
        ctx.restore();
      }
    }

    drawPlayer(ctx, g) {
      const p = g.player;
      const cls = NR.CLASSES[p.classId] || NR.CLASSES.elementalist;
      const key = 'hero-' + p.classId;
      const img = this.getReadySprite(key);
      const size = 76;

      ctx.save();
      ctx.translate(p.x, p.y);

      // Soft contact shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
      ctx.beginPath(); ctx.ellipse(0, 22, 23, 9, 0, 0, Math.PI * 2); ctx.fill();

      // Iconic rotating arcane magic circle under hero's feet (style-a-dark-fantasy.jpg!)
      this.drawMagicCircle(ctx, 0, 14, 34, cls.color, g.time * 0.9, 0.72, 6);

      // Berserk crimson rage aura
      const rage = NR.Combat.getBerserkRatio(p);
      if (rage > 0.15) {
        this.drawMagicCircle(ctx, 0, 14, 42 + Math.sin(g.time * 10) * 3, '#ff3b6b', -g.time * 2.2, 0.45 + rage * 0.4, 8);
      }

      // Dynamic movement bounce, lean, horizontal flip & breathing
      const moving = Math.hypot(p.vx, p.vy) > 12;
      const walk = p.walkTime || 0;
      const bob = moving ? -Math.abs(Math.sin(walk)) * 4.5 : Math.sin(g.time * 3.2) * 1.4;
      const sx = moving ? 1 + Math.sin(walk * 2) * 0.04 : 1;
      const sy = moving ? 1 - Math.sin(walk * 2) * 0.04 : 1 + Math.sin(g.time * 3.2) * 0.02;
      const flip = (p.facingX || 1) < 0;
      const tilt = moving ? (p.vx > 0 ? 0.06 : -0.06) : 0;

      ctx.save();
      ctx.translate(0, bob);
      ctx.rotate(tilt);
      ctx.scale((flip ? -1 : 1) * sx, sy);

      if (img) {
        ctx.drawImage(img, -size * 0.5, -size * 0.62, size, size);
        if (p.hurtFlash > 0) {
          const wSil = this.getWhiteSilhouette(key);
          if (wSil) {
            ctx.globalAlpha = Math.min(0.85, p.hurtFlash / 0.22);
            ctx.drawImage(wSil, -size * 0.5, -size * 0.62, size, size);
            ctx.globalAlpha = 1;
          }
        }
      } else {
        ctx.fillStyle = p.hurtFlash > 0 ? '#ffffff' : cls.color;
        ctx.beginPath(); ctx.arc(0, 0, p.radius, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      // Status overlays (Ice prison / Purple snare / Green poison)
      if (p.freezeTimer > 0) {
        ctx.strokeStyle = '#9ef7ff';
        ctx.fillStyle = 'rgba(56, 232, 255, 0.30)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(0, -34); ctx.lineTo(24, -4); ctx.lineTo(14, 24); ctx.lineTo(-14, 24); ctx.lineTo(-24, -4);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (p.slowTimer > 0) {
        ctx.strokeStyle = '#e843ff';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.arc(0, 4, 34, g.time * 2, g.time * 2 + Math.PI * 1.7); ctx.stroke();
        ctx.setLineDash([]);
      }
      if (p.poisonFx > 0) {
        ctx.strokeStyle = '#85ff4d';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 4, 30, 0, Math.PI * 2); ctx.stroke();
      }

      // World HP bar under hero
      const bw = 48, bh = 5;
      ctx.fillStyle = 'rgba(4, 6, 16, 0.85)';
      ctx.fillRect(-bw * 0.5 - 1, 31, bw + 2, bh + 2);
      const hpRatio = Math.max(0, p.hp / Math.max(1, p.stats.maxHp));
      ctx.fillStyle = hpRatio > 0.35 ? '#34f5a8' : '#ff3b6b';
      ctx.fillRect(-bw * 0.5, 32, bw * hpRatio, bh);

      ctx.restore();
    }

    drawProjectiles(ctx, g) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < g.projectiles.length; i++) {
        const pr = g.projectiles[i];
        ctx.save();
        ctx.translate(pr.x, pr.y);
        if (pr.kind === 'wind') {
          ctx.rotate(pr.angle);
          ctx.strokeStyle = 'rgba(56, 232, 255, 0.55)';
          ctx.lineWidth = 9;
          ctx.beginPath(); ctx.arc(-4, 0, 16, -1.1, 1.1); ctx.stroke();
          ctx.strokeStyle = '#e6fdff';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(-2, 0, 16, -0.95, 0.95); ctx.stroke();
        } else if (pr.kind === 'fireball') {
          ctx.rotate(pr.angle || Math.atan2(pr.vy, pr.vx));
          // Blazing comet tail
          const tail = ctx.createLinearGradient(-34, 0, pr.radius, 0);
          tail.addColorStop(0, 'rgba(255, 60, 10, 0)');
          tail.addColorStop(0.55, 'rgba(255, 118, 28, 0.72)');
          tail.addColorStop(1, 'rgba(255, 240, 160, 0.95)');
          ctx.fillStyle = tail;
          ctx.beginPath();
          ctx.moveTo(pr.radius, 0);
          ctx.lineTo(-34, -pr.radius * 0.9);
          ctx.lineTo(-26, 0);
          ctx.lineTo(-34, pr.radius * 0.9);
          ctx.closePath(); ctx.fill();
          // White-hot core
          ctx.fillStyle = '#ff6a1a';
          ctx.beginPath(); ctx.arc(0, 0, pr.radius * 1.15, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff9d6';
          ctx.beginPath(); ctx.arc(2, 0, pr.radius * 0.55, 0, Math.PI * 2); ctx.fill();
        } else if (pr.kind === 'axe') {
          ctx.rotate(pr.spin);
          ctx.strokeStyle = 'rgba(255, 59, 107, 0.6)';
          ctx.lineWidth = 8;
          ctx.beginPath(); ctx.arc(0, 0, 16, -0.95, 0.95); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, 16, Math.PI - 0.95, Math.PI + 0.95); ctx.stroke();
          ctx.strokeStyle = '#ffd166';
          ctx.lineWidth = 2.6;
          ctx.beginPath(); ctx.arc(0, 0, 16, -0.8, 0.8); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, 16, Math.PI - 0.8, Math.PI + 0.8); ctx.stroke();
        } else {
          ctx.fillStyle = pr.color;
          ctx.beginPath(); ctx.arc(0, 0, pr.radius * 1.35, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(0, 0, pr.radius * 0.55, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();
    }

    drawVfx(ctx, g) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < g.vfx.length; i++) {
        const v = g.vfx[i];
        const t = 1 - v.life / v.maxLife;
        const alpha = Math.max(0, v.life / v.maxLife);
        if (v.kind === 'ring') {
          const r = v.r0 + (v.r1 - v.r0) * t;
          if (v.fill) {
            ctx.fillStyle = v.fill;
            ctx.globalAlpha = alpha;
            ctx.beginPath(); ctx.arc(v.x, v.y, r, 0, Math.PI * 2); ctx.fill();
          }
          ctx.strokeStyle = v.color;
          ctx.globalAlpha = alpha * 0.45;
          ctx.lineWidth = 10 * (1 - t * 0.5);
          ctx.beginPath(); ctx.arc(v.x, v.y, r, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.globalAlpha = alpha * 0.85;
          ctx.lineWidth = 2.5 * (1 - t * 0.5);
          ctx.beginPath(); ctx.arc(v.x, v.y, r, 0, Math.PI * 2); ctx.stroke();
        } else if (v.kind === 'slash') {
          // Layered crimson-gold whirlwind blade arc (style-a-dark-fantasy.jpg!)
          const a0 = v.angle + t * 1.9;
          const span = Math.PI * 1.55;
          ctx.strokeStyle = '#ff2855';
          ctx.globalAlpha = alpha * 0.55;
          ctx.lineWidth = 22 * alpha;
          ctx.beginPath(); ctx.arc(v.x, v.y, v.r * 0.86, a0, a0 + span); ctx.stroke();
          ctx.strokeStyle = '#ff9234';
          ctx.globalAlpha = alpha * 0.82;
          ctx.lineWidth = 10 * alpha;
          ctx.beginPath(); ctx.arc(v.x, v.y, v.r * 0.88, a0 + 0.15, a0 + span); ctx.stroke();
          ctx.strokeStyle = '#fff5d6';
          ctx.globalAlpha = alpha;
          ctx.lineWidth = 3.2 * alpha;
          ctx.beginPath(); ctx.arc(v.x, v.y, v.r * 0.91, a0 + 0.35, a0 + span); ctx.stroke();
        } else if (v.kind === 'lightning' && v.points.length > 1) {
          const drawBolt = (width, color, aMul) => {
            ctx.strokeStyle = color;
            ctx.globalAlpha = alpha * aMul;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.moveTo(v.points[0].x, v.points[0].y);
            for (let k = 1; k < v.points.length; k++) {
              const p0 = v.points[k - 1], p1 = v.points[k];
              const dx = p1.x - p0.x, dy = p1.y - p0.y;
              const j1x = p0.x + dx * 0.33 + (Math.random() - 0.5) * 24;
              const j1y = p0.y + dy * 0.33 + (Math.random() - 0.5) * 24;
              const j2x = p0.x + dx * 0.67 + (Math.random() - 0.5) * 24;
              const j2y = p0.y + dy * 0.67 + (Math.random() - 0.5) * 24;
              ctx.lineTo(j1x, j1y);
              ctx.lineTo(j2x, j2y);
              ctx.lineTo(p1.x, p1.y);
            }
            ctx.stroke();
          };
          drawBolt(8, v.color, 0.45);
          drawBolt(2.4, '#eefaff', 0.95);
        } else if (v.kind === 'cone_flash') {
          ctx.fillStyle = v.color;
          ctx.globalAlpha = alpha * 0.55;
          ctx.beginPath();
          ctx.moveTo(v.x, v.y);
          ctx.arc(v.x, v.y, v.range, v.angle - v.arc * 0.5, v.angle + v.arc * 0.5);
          ctx.closePath(); ctx.fill();
        } else if (v.kind === 'beam') {
          ctx.save();
          ctx.translate(v.x, v.y);
          ctx.rotate(v.angle);
          ctx.fillStyle = v.color;
          ctx.globalAlpha = alpha * 0.65;
          ctx.fillRect(0, -v.width * 0.55, v.length, v.width * 1.1);
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = alpha * 0.92;
          ctx.fillRect(0, -v.width * 0.2, v.length, v.width * 0.4);
          ctx.restore();
        }
      }
      ctx.restore();
    }

    drawParticles(ctx, g) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < g.particles.length; i++) {
        const pt = g.particles[i];
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    drawAmbientMotes(ctx, g) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < this.motes.length; i++) {
        const m = this.motes[i];
        const y = ((m.y - g.time * m.sp) % NR.WORLD.height + NR.WORLD.height) % NR.WORLD.height;
        const x = m.x + Math.sin(g.time * 1.3 + m.ph) * 14;
        ctx.globalAlpha = 0.22 + Math.sin(g.time * 2.4 + m.ph) * 0.14;
        ctx.fillStyle = m.c;
        ctx.beginPath(); ctx.arc(x, y, m.s, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    drawFloats(ctx, g) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < g.floats.length; i++) {
        const f = g.floats[i];
        ctx.globalAlpha = Math.max(0, f.life / f.maxLife);
        ctx.font = (f.big ? '900 18px ' : '700 13px ') + 'system-ui, sans-serif';
        ctx.strokeStyle = 'rgba(5, 7, 16, 0.9)';
        ctx.lineWidth = 3.5;
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
      }
      ctx.restore();
    }

    drawJoystick(ctx, stick) {
      ctx.save();
      ctx.strokeStyle = 'rgba(232, 198, 120, 0.42)';
      ctx.fillStyle = 'rgba(12, 16, 36, 0.34)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(stick.ox, stick.oy, 44, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(72, 234, 255, 0.85)';
      ctx.beginPath(); ctx.arc(stick.cx, stick.cy, 19, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    drawDemoDot(ctx, g, w, h) {
      const bx = w * 0.5, by = h * 0.72;
      const kx = bx + g.demoTouch.x * 34;
      const ky = by + g.demoTouch.y * 34;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bx, by, 38, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
      ctx.beginPath(); ctx.arc(kx, ky, 19, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.beginPath(); ctx.arc(kx, ky, 13, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    drawBanner(ctx, banner, w, h) {
      const alpha = Math.min(1, banner.timer * 2.2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '900 22px system-ui, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const y = h * 0.28;
      ctx.strokeStyle = 'rgba(5, 7, 16, 0.92)';
      ctx.lineWidth = 5;
      ctx.strokeText(banner.text, w * 0.5, y);
      ctx.fillStyle = banner.color;
      ctx.fillText(banner.text, w * 0.5, y);
      ctx.restore();
    }
  }

  NR.GameRenderer = GameRenderer;
})(window);
