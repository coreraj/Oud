/* Shared page texture. Only section surfaces are cleared; nested cards stay intact. */
(() => {
  'use strict';
  const layer = document.getElementById('OudGlobalTexture');
  if (!layer) return;
  const protectedRoot = /header|footer|slideshow|hero|announcement|marquee|popup|drawer|modal|offcanvas|apps|password-header/i;
  const customRoots = '.oud-faq,.oud-notes,.oud-values,.oud-nature,.oud-tp';
  const localLayers = '.of-background,.oud-notes__background,.oud-values__texture,.oud-values__overlay,.oud-nature__background,.oud-tp__texture';
  let frame = 0;
  let scanNeeded = true;
  function neutral(el) {
    const style = getComputedStyle(el);
    if (style.backgroundImage !== 'none') return false;
    const c = style.backgroundColor.match(/[\d.]+/g);
    if (!c || c.length < 3) return false;
    if (c.length > 3 && +c[3] < .05) return true;
    const rgb = c.slice(0, 3).map(Number);
    return Math.min(...rgb) >= 195 && Math.max(...rgb) - Math.min(...rgb) <= 45;
  }
  function scan() {
    // Restore previous decisions first, so theme editor changes are respected.
    document.querySelectorAll('[data-oud-texture-surface],[data-oud-texture-local]').forEach(el => {
      el.removeAttribute('data-oud-texture-surface');
      el.removeAttribute('data-oud-texture-local');
    });
    if (layer.dataset.reveal !== 'true') return;
    document.querySelectorAll('[data-oud-texture-config]').forEach(config => {
      const section = document.getElementById(config.dataset.sectionId);
      if (!section || config.dataset.independent === 'true') return;
      if (section.closest('.shopify-section-group-header-group,.shopify-section-group-footer-group') || protectedRoot.test(section.className)) return;
      const custom = section.querySelector(customRoots);
      // Some OUD roots use IDs instead of named root classes.
      const root = custom || Array.from(section.children).find(el => el.matches('section[id^="Oud"],section[id^="oud-"],div[id^="oud-"]'));
      if (root && !protectedRoot.test(root.className + ' ' + root.id)) {
        if (!neutral(root)) return;
        root.setAttribute('data-oud-texture-surface', 'true');
        root.querySelectorAll(localLayers).forEach(el => el.setAttribute('data-oud-texture-local','true'));
      }
      // Only wrappers and section-level scheme surfaces, never cards or controls.
      const candidates = [section, ...section.querySelectorAll(':scope > .hdt-s-gradient,:scope > .hdt-section-spacing,:scope > .hdt-website-wrapper,:scope > .hdt-container > .hdt-s-gradient')];
      candidates.forEach(el => { if (neutral(el)) el.setAttribute('data-oud-texture-surface','true'); });
    });
  }
  function tiles() {
    if (layer.dataset.mode !== 'mirror') return;
    const vars = getComputedStyle(document.documentElement);
    const scale = parseFloat(vars.getPropertyValue(innerWidth <= 749 ? '--oud-texture-mobile-scale' : '--oud-texture-scale')) || 100;
    const width = document.body.clientWidth * Math.max(100, scale) / 100;
    const height = width / (parseFloat(layer.dataset.ratio) || 1);
    if (!width || !height) return;
    const count = Math.ceil(layer.clientHeight / height);
    while (layer.children.length > count) layer.lastElementChild.remove();
    while (layer.children.length < count) {
      const tile = document.createElement('div');
      tile.className = 'oud-texture-tile';
      layer.append(tile);
    }
    Array.from(layer.children).forEach((tile, i) => {
      // Round shared boundaries to physical pixels to avoid subpixel hairlines.
      const top = Math.round(i * height * devicePixelRatio) / devicePixelRatio;
      const bottom = Math.round((i + 1) * height * devicePixelRatio) / devicePixelRatio;
      tile.style.cssText = `top:${top}px;width:${width}px;height:${bottom-top}px`;
    });
    layer.classList.add('oud-texture-tiled');
  }
  function schedule(rescan = false) {
    scanNeeded ||= rescan;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (scanNeeded) { scanNeeded = false; scan(); }
      tiles();
    });
  }
  if ('ResizeObserver' in window) new ResizeObserver(() => schedule()).observe(document.body);
  new MutationObserver(records => {
    if (records.some(record => !layer.contains(record.target) && record.target !== layer)) schedule(true);
  }).observe(document.body, { childList:true, subtree:true });
  window.addEventListener('resize', () => schedule());
  window.addEventListener('load', () => schedule(true), { once:true });
  document.addEventListener('shopify:section:load', () => schedule(true));
  document.addEventListener('shopify:section:reorder', () => schedule(true));
  schedule(true);
})();
