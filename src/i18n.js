/* src/i18n.js — Lightweight zero-dependency i18n loader for standalone H5 build */
(function (root) {
  'use strict';

  const NR = (root.NR = root.NR || {});
  const LANG_KEY = 'neon_survivor_rush_lang_v1';
  const SUPPORTED = ['zh-CN', 'en'];

  function detectInitialLang() {
    try {
      const saved = root.localStorage.getItem(LANG_KEY);
      if (saved && SUPPORTED.includes(saved)) return saved;
    } catch (e) {}
    const nav = (root.navigator && root.navigator.language) || 'zh-CN';
    return nav.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  }

  function resolvePath(obj, path) {
    if (!obj) return undefined;
    const parts = path.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length; i++) {
      if (cur == null || typeof cur !== 'object') return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function format(str, params) {
    if (typeof str !== 'string' || !params) return str;
    return str.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? String(params[k]) : '{' + k + '}'));
  }

  class WebI18n {
    constructor() {
      this.lang = detectInitialLang();
      this.cache = Object.create(null);
      this.listeners = [];
      this.ready = this.load(this.lang);
    }

    async load(lang) {
      const target = SUPPORTED.includes(lang) ? lang : 'zh-CN';
      if (!this.cache[target]) {
        try {
          const res = await fetch('locales/' + target + '.json', { cache: 'default' });
          if (res.ok) {
            this.cache[target] = await res.json();
          }
        } catch (e) {}
      }
      if (!this.cache[target] && target !== 'zh-CN') {
        try {
          const fallback = await fetch('locales/zh-CN.json');
          if (fallback.ok) this.cache['zh-CN'] = await fallback.json();
        } catch (e) {}
      }
      this.lang = target;
      document.documentElement.lang = target;
      try { root.localStorage.setItem(LANG_KEY, target); } catch (e) {}
      return this.cache[target];
    }

    async setLocale(lang) {
      await this.load(lang);
      for (let i = 0; i < this.listeners.length; i++) {
        try { this.listeners[i](this.lang); } catch (e) {}
      }
    }

    toggle() {
      return this.setLocale(this.lang === 'zh-CN' ? 'en' : 'zh-CN');
    }

    onChange(fn) {
      this.listeners.push(fn);
    }

    get(path, params) {
      const dict = this.cache[this.lang] || this.cache['zh-CN'] || this.cache['en'];
      const val = resolvePath(dict, path);
      if (typeof val === 'string') return format(val, params);
      return path;
    }

    t(key, params) {
      const dict = this.cache[this.lang] || this.cache['zh-CN'] || this.cache['en'];
      const val = resolvePath(dict, 'ui.' + key);
      if (typeof val === 'string') return format(val, params);
      return key;
    }
  }

  NR.WebI18n = WebI18n;
})(window);
