  /* ============================================================
     MOTION: guilloche hero, 3D tilt, scroll reveal, count-up
     ============================================================ */
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Guilloche: the engraved wave pattern of stamp paper, drawn as slowly shifting sine bands
  (function guilloche() {
    const cv = $('#guilloche'); if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d'); let w = 0, h = 0, t = 0, running = true, last = 0;
    function size() { const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); w = r.width; h = r.height; cv.width = w * d; cv.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
    function draw() {
      ctx.clearRect(0, 0, w, h);
      const bands = [[h * 0.30, 26], [h * 0.72, 22]];
      bands.forEach(([cy, n], bi) => {
        for (let i = 0; i < n; i++) {
          const k = i / n;
          ctx.beginPath();
          ctx.strokeStyle = `rgba(212,178,122,${0.06 + 0.12 * Math.sin(k * Math.PI)})`;
          ctx.lineWidth = 0.8;
          for (let x = 0; x <= w; x += 4) {
            const y = cy + Math.sin(x * 0.0065 + k * 6.283 + t * (bi ? -1 : 1)) * (38 + 26 * Math.sin(x * 0.0021 + t * 0.6)) + Math.sin(x * 0.019 + k * 12.5) * 6;
            x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.stroke();
        }
      });
      // a rosette, as on banknotes and stamp paper
      const rx = w * 0.86, ry = h * 0.18, R = Math.min(140, w * 0.12);
      for (let j = 0; j < 18; j++) {
        ctx.beginPath(); ctx.strokeStyle = 'rgba(212,178,122,.10)';
        for (let a = 0; a <= 6.3; a += 0.02) {
          const r = R * (0.62 + 0.3 * Math.sin(9 * a + j * 0.35 + t * 0.5));
          const x = rx + r * Math.cos(a), y = ry + r * Math.sin(a);
          a ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
    }
    function loop(ts) {
      if (!running) return;
      if (ts - last > 40) { t += 0.012; draw(); last = ts; }
      requestAnimationFrame(loop);
    }
    size(); draw();
    window.addEventListener('resize', () => { size(); draw(); });
    if (reduceMotion) return;
    const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => {
      const vis = es[0].isIntersecting && !$('#page-home').hidden;
      if (vis && !running) { running = true; requestAnimationFrame(loop); } else if (!vis) running = false;
    }) : null;
    if (io) io.observe(cv);
    requestAnimationFrame(loop);
  })();

  // 3D tilt of the document stack, following the pointer
  (function tilt() {
    const hero = $('.hero2'), doc = $('#doc3d'); if (!hero || !doc || reduceMotion) return;
    hero.addEventListener('pointermove', e => {
      const r = hero.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      doc.style.setProperty('--ry', (-18 + x * 22).toFixed(2) + 'deg');
      doc.style.setProperty('--rx', (12 - y * 16).toFixed(2) + 'deg');
    });
    hero.addEventListener('pointerleave', () => { doc.style.setProperty('--ry', '-18deg'); doc.style.setProperty('--rx', '12deg'); });
  })();

  // Scroll reveal: elements are visible at rest; they play an entrance the first time they scroll into view
  const revealIO = (!reduceMotion && 'IntersectionObserver' in window) ? new IntersectionObserver(es => {
    es.forEach(en => { if (en.isIntersecting) { en.target.classList.add('play'); revealIO.unobserve(en.target); } });
  }, { rootMargin: '0px 0px -8% 0px' }) : null;
  if (revealIO) $$('.rv').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.top > window.innerHeight) revealIO.observe(el);   // only below-the-fold elements animate
  });

  // Count-up for report numbers
  function countUp(el, to, ms) {
    if (reduceMotion || !to) { el.textContent = to; return; }
    const t0 = performance.now();
    (function step(now) { const p = Math.min(1, (now - t0) / ms); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); })(t0);
  }
  window.__fpCountUp = countUp;
