/* OPTIMUS UI effects: scramble text (hover + reveal), welcome video scrub. Vanilla JS, no deps. */
(function () {
  'use strict';
  const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+~|}{[]:;?><';
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rand = () => CHARS[Math.floor(Math.random() * CHARS.length)];

  // Hover scramble: scramble everything, then reveal left to right (4 frames per character).
  const timers = new WeakMap();
  function hoverScramble(el) {
    const text = el.dataset.orig || (el.dataset.orig = el.textContent);
    if (reduce()) return;
    clearInterval(timers.get(el));
    let frame = 0;
    const total = text.length * 4;
    const t = setInterval(() => {
      frame++;
      const reveal = Math.floor(frame / 4);
      el.textContent = [...text].map((ch, i) => (ch === ' ' ? ' ' : i < reveal ? ch : rand())).join('');
      if (frame >= total) { clearInterval(t); el.textContent = text; }
    }, 25);
    timers.set(el, t);
  }
  function hoverReset(el) {
    clearInterval(timers.get(el));
    if (el.dataset.orig) el.textContent = el.dataset.orig;
  }

  // Entrance reveal: characters resolve left to right, 0.5 characters per frame, starting after `delay` ms.
  function reveal(el, text, delay = 0) {
    el.innerHTML = '&nbsp;';
    if (reduce()) { el.textContent = text; return; }
    setTimeout(() => {
      let cursor = 0;
      const t = setInterval(() => {
        cursor += 0.5;
        const n = Math.floor(cursor);
        el.textContent = [...text].map((ch, i) => {
          if (ch === ' ') return ' ';
          if (i < n) return ch;
          if (i < n + 3) return rand();
          return '';
        }).join('');
        if (n >= text.length) { clearInterval(t); el.textContent = text; }
      }, 25);
    }, delay);
  }

  // Event delegation: any element with data-scramble gets the hover effect, including ones rendered later.
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest && e.target.closest('[data-scramble]');
    if (el && !el.contains(e.relatedTarget)) hoverScramble(el);
  });
  document.addEventListener('mouseout', (e) => {
    const el = e.target.closest && e.target.closest('[data-scramble]');
    if (el && !el.contains(e.relatedTarget)) hoverReset(el);
  });

  // Welcome video: scrubbed by horizontal mouse movement instead of autoplaying.
  function scrubVideo(video, box) {
    if (!video || reduce()) return;
    let last = null;
    box.addEventListener('mousemove', (e) => {
      if (!video.duration || Number.isNaN(video.duration)) return;
      if (last !== null) {
        const dx = e.clientX - last;
        const target = Math.min(Math.max(video.currentTime + dx * 0.01, 0), video.duration);
        if (video.readyState >= 2) video.currentTime = target;
      }
      last = e.clientX;
    });
    video.addEventListener('error', () => { box.classList.add('no-video'); });
  }

  window.OptimusUI = { reveal, hoverScramble, scrubVideo, reduce };
})();
