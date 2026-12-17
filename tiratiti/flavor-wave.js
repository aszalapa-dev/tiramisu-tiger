(() => {
  const section = document.querySelector('#parfums');
  if (!section || !window.ResizeObserver || !CSS.supports('container-type: size')) return;

  const grid = section.querySelector('.flavor-grid');
  const cards = [...grid.querySelectorAll('.flavor-card')];
  const controls = section.querySelector('.flavor-controls');
  const [previous, next] = controls.querySelectorAll('button');
  const caption = section.querySelector('#flavor-caption');
  const curve = section.querySelector('.wave-ground > path');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
  const wrap = (x, length) => ((x % length) + length) % length;

  // Two turns keep both edges filled as the last flavour passes the first.
  // Only the active description is announced, never the repeated images.
  const track = document.createElement('div');
  track.className = 'flavor-track';
  track.setAttribute('aria-hidden', 'true');
  const cans = [...cards, ...cards].map(card => {
    const can = document.createElement('div');
    can.className = 'flavor-can';
    const photo = card.querySelector('img').cloneNode();
    photo.draggable = false;
    photo.alt = '';
    photo.style.clipPath = 'url(#' + card.dataset.outline + ')';
    can.append(photo);
    track.append(can);
    return can;
  });

  let index = 0, position = 0, selected = -1, frame = 0;
  let step = 1, lift = 0, tilt = 0, drag = null;

  function showCaption(active) {
    if (active === selected) return;
    const card = cards[active];
    const title = card.querySelector('h3').cloneNode(true);
    const description = card.querySelector('p').cloneNode(true);
    caption.replaceChildren(title, description);
    if (selected !== -1 && !reduced.matches && caption.animate) {
      for (const element of [title, description]) {
        element.animate([{opacity: 0, transform: 'translateY(6px)'}, {opacity: 1, transform: 'none'}],
          {duration: 260, easing: 'ease-out'});
      }
    }
    selected = active;
  }

  function paint() {
    showCaption(wrap(Math.round(position), cards.length));
    const half = cans.length / 2;
    cans.forEach((can, i) => {
      const offset = wrap(i - position + half, cans.length) - half;
      const distance = Math.abs(offset);
      can.hidden = distance >= 1.6;
      if (can.hidden) return;
      const t = Math.min(1, distance);
      const depth = t * t * (3 - 2 * t);
      const angle = tilt * clamp(offset, -1, 1);
      const scale = 1 - .32 * depth;
      can.classList.toggle('is-neighbor', distance > .5);
      can.dataset.direction = Math.sign(offset);
      can.style.zIndex = distance < .5 ? 2 : 1;
      can.style.opacity = clamp(1 - .065 * depth - Math.max(0, distance - 1.08) * 2.12, 0, 1);
      can.style.setProperty('--shadow', 1 - .7 * depth);
      can.style.setProperty('--counter-tilt', -angle + 'deg');
      can.style.transform = `translate(-50%, -50%) translate3d(${offset * step}px, ${-depth * lift}px, 0) rotate(${angle}deg) scale(${scale})`;
    });
    const shift = reduced.matches ? 0 : Math.sin(position * Math.PI * 2) * 111;
    curve.setAttribute('d', `M0 22 C${375-shift} -31 ${488-shift} 226 ${827-shift} 173 S${1237-shift} 0 1440 50 V305 H0Z`);
  }

  function measure() {
    const width = section.clientWidth, height = section.clientHeight;
    const portrait = width < height;
    step = portrait ? Math.max(.42 * width, .63 * track.clientHeight) : Math.min(.315 * width, .59 * height);
    lift = height * (portrait ? .019 : .036);
    tilt = portrait ? 10 : 12.5;
    paint();
  }

  function go(destination) {
    cancelAnimationFrame(frame);
    index = destination;
    if (reduced.matches || Math.abs(index - position) < .001) {
      position = index;
      paint();
      return;
    }
    const start = performance.now();
    const from = position;
    const duration = Math.min(650, 310 + Math.abs(index - from) * 250);
    function tick(now) {
      const t = clamp((now - start) / duration, 0, 1);
      position = index + (from - index) * (1 - t) ** 4 * (1 + 3.1 * t);
      paint();
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }

  previous.addEventListener('click', () => go(index - 1));
  next.addEventListener('click', () => go(index + 1));
  section.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    go(index + (event.key === 'ArrowRight' ? 1 : -1));
  });

  section.addEventListener('pointerdown', event => {
    if (drag || !event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
    const neighbor = event.target.closest('.is-neighbor');
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp,
      direction: Number(neighbor?.dataset.direction || 0), moving: false
    };
    section.setPointerCapture(event.pointerId);
  });
  section.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moving) {
      if (Math.hypot(dx, dy) < 7) return;
      if (Math.abs(dx) <= Math.abs(dy)) {
        drag = null;
        section.releasePointerCapture(event.pointerId);
        return;
      }
      cancelAnimationFrame(frame);
      drag.moving = true;
      drag.start = position;
      section.classList.add('is-dragging');
    }
    position = drag.start - clamp(dx / step, -1.12, 1.12);
    paint();
  });
  function release(event) {
    if (event.pointerId !== drag?.id) return;
    const gesture = drag;
    drag = null;
    section.classList.remove('is-dragging');
    if (gesture.moving) {
      const dx = event.clientX - gesture.x;
      const quick = event.timeStamp - gesture.time < 240;
      const threshold = quick ? 17 : Math.min(65, step * .19);
      const change = event.type === 'pointerup' && Math.abs(dx) > threshold;
      go(Math.round(gesture.start) - (change ? Math.sign(dx) : 0));
    } else if (gesture.direction && event.type === 'pointerup') {
      go(index + gesture.direction);
    }
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    section.addEventListener(name, release);
  }

  // One horizontal trackpad gesture advances one flavour. Leave vertical
  // wheel input to the page, including its existing smooth-scroll handler.
  let wheelTime = -Infinity, wheelDelta = 0;
  section.addEventListener('wheel', event => {
    if (drag || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const dx = event.deltaX || (event.shiftKey ? event.deltaY : 0);
    if (!dx || (!event.shiftKey && Math.abs(dx) <= Math.abs(event.deltaY))) return;
    if (event.cancelable) event.preventDefault();
    if (event.timeStamp - wheelTime > 180) wheelDelta = 0;
    wheelTime = event.timeStamp;
    if (Math.abs(wheelDelta) >= 34) return;
    wheelDelta += dx * (event.deltaMode ? 16 : 1);
    if (Math.abs(wheelDelta) >= 34) go(index + Math.sign(wheelDelta));
  }, {passive: false});

  grid.replaceWith(track);
  section.classList.add('is-carousel');
  section.setAttribute('aria-roledescription', 'carrousel');
  controls.hidden = false;
  measure();
  new ResizeObserver(measure).observe(section);
})();
