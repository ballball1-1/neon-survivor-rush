/* src/storage.js — Standalone localStorage persistence for 暗夜无双 H5 */
(function (root) {
  'use strict';

  const NR = (root.NR = root.NR || {});
  const LOCAL_KEY = 'neon_survivor_rush_web_v1';

  class StoreBridge {
    constructor() {
      this.store = {};
      this.meta = {
        bestScore: 0,
        bestWave: 0,
        totalKills: 0,
        totalRuns: 0,
        soulRank: 0,
        lastClass: 'elementalist',
        clearedClasses: [],
        muted: false,
      };
      this.loadRaw();
    }

    loadRaw() {
      try {
        const raw = root.localStorage.getItem(LOCAL_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') this.store = parsed;
        }
      } catch (e) {}

      if (this.store.meta) {
        try {
          const m = typeof this.store.meta === 'string' ? JSON.parse(this.store.meta) : this.store.meta;
          if (m && typeof m === 'object') {
            this.meta = Object.assign(this.meta, m);
            if (!Array.isArray(this.meta.clearedClasses)) this.meta.clearedClasses = [];
          }
        } catch (e) {}
      }
    }

    flush() {
      try {
        root.localStorage.setItem(LOCAL_KEY, JSON.stringify(this.store));
      } catch (e) {}
    }

    saveMeta() {
      this.store.meta = JSON.stringify(this.meta);
      this.flush();
    }

    saveCheckpoint(snapshot) {
      if (!snapshot) return;
      this.store.run = JSON.stringify(snapshot);
      this.flush();
    }

    loadCheckpoint() {
      if (!this.store.run) return null;
      try {
        const snap = typeof this.store.run === 'string' ? JSON.parse(this.store.run) : this.store.run;
        if (snap && snap.v === 1 && snap.wave >= 1 && snap.wave <= NR.WORLD.totalWaves) return snap;
      } catch (e) {}
      return null;
    }

    clearCheckpoint() {
      delete this.store.run;
      this.flush();
    }

    recordRunEnd(summary) {
      this.meta.totalRuns += 1;
      this.meta.totalKills += summary.kills;
      this.meta.bestScore = Math.max(this.meta.bestScore, summary.score);
      this.meta.bestWave = Math.max(this.meta.bestWave, summary.wave);
      this.meta.lastClass = summary.classId || this.meta.lastClass;
      if (summary.victory && summary.classId && !this.meta.clearedClasses.includes(summary.classId)) {
        this.meta.clearedClasses.push(summary.classId);
      }
      const nextRank = Math.min(8, Math.floor(this.meta.totalKills / 120) + this.meta.clearedClasses.length);
      this.meta.soulRank = Math.max(this.meta.soulRank, nextRank);
      delete this.store.run;
      this.store.meta = JSON.stringify(this.meta);
      this.flush();
    }
  }

  NR.StoreBridge = StoreBridge;
})(window);
