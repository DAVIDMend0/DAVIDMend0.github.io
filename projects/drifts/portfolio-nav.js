/* ==========================================================================
   portfolio-nav.js: behaviour for the portfolio nav on DRIFTS pages
   (markup + portfolio-nav.css). Theme switch (shared with the portfolio via
   localStorage "theme"), mobile menu, and space under the fixed bar.
   Pages can listen for the "pf-theme" event to redraw canvases.
   ========================================================================== */
(function () {
  'use strict';
  const nav = document.querySelector('.pfn');
  if (!nav) return;
  const root = document.documentElement;

  // Keep content clear of the fixed bar, and anchors (#explore…) clear of it too
  function fit() {
    const h = nav.offsetHeight;
    document.body.style.paddingTop = h + 'px';
    root.style.scrollPaddingTop = (h + 12) + 'px';
    root.style.setProperty('--pfn-h', h + 'px');   // for sticky elements on the page
  }
  fit();
  window.addEventListener('resize', fit);
  window.addEventListener('load', fit);

  // Theme: same storage key and class as the main site
  const toggle = nav.querySelector('.pfn-theme');
  function syncToggle() {
    const light = root.classList.contains('light-mode');
    toggle.setAttribute('aria-pressed', String(!light));
    toggle.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
  }
  if (toggle) {
    syncToggle();
    toggle.addEventListener('click', () => {
      const light = !root.classList.contains('light-mode');
      root.classList.toggle('light-mode', light);
      try { localStorage.setItem('theme', light ? 'light' : 'dark'); } catch (e) {}
      syncToggle();
      window.dispatchEvent(new CustomEvent('pf-theme', { detail: { light } }));
    });
  }

  // Mobile menu
  const burger = nav.querySelector('.pfn-burger');
  const links = nav.querySelector('.pfn-links');
  function setOpen(open) {
    links.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', String(open));
    burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  if (burger && links) {
    burger.addEventListener('click', () => setOpen(!links.classList.contains('open')));
    links.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && links.classList.contains('open')) { setOpen(false); burger.focus(); } });
  }
})();
