(() => {
  const selector = '.index .segments > .item > .cover a, .index a.post-item-cover';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const expandDuration = 540;
  let journey;
  let layer;
  let timeout;

  function clearLayer() {
    clearTimeout(timeout);
    if (layer) layer.remove();
    if (journey) journey.shrink = null;
    layer = null;
  }

  function createLayer(src, returning) {
    clearLayer();
    layer = document.createElement('div');
    layer.className = 'cover-transition' + (returning ? ' returning' : '');
    layer.setAttribute('aria-hidden', 'true');
    const frame = document.createElement('div');
    const image = new Image();
    image.dataset.loaded = 'true';
    image.src = src;
    frame.append(image);
    const backdrop = document.createElement('div');
    backdrop.className = 'cover-backdrop';
    backdrop.style.backgroundImage = 'url(' + JSON.stringify(src) + ')';
    layer.append(frame, backdrop);
    document.body.append(layer);
    // Never let a failed or interrupted navigation cover the page indefinitely.
    timeout = setTimeout(clearLayer, 3000);
    return layer;
  }

  // Read the visible frame once, including any scroll offset applied by followCard.
  function snapshot() {
    const frame = layer?.firstElementChild;
    if (!frame?.style.width) return;
    const style = getComputedStyle(frame);
    return {
      box: frame.getBoundingClientRect(),
      imageWidth: frame.firstElementChild.getBoundingClientRect().width,
      clipPath: style.clipPath, borderRadius: style.borderRadius, filter: style.filter,
      opacity: getComputedStyle(layer).opacity,
      backdrop: getComputedStyle(layer.lastElementChild).opacity
    };
  }

  function measureCard(link) {
    const cover = link.closest('.cover, .post-item-cover');
    const style = getComputedStyle(cover);
    return { box: cover.getBoundingClientRect(), clipPath: style.clipPath, borderRadius: style.borderRadius };
  }

  function animateCover(overlay, trip, returning, start) {
    const { link, card } = trip;
    const cover = link.closest('.cover, .post-item-cover');
    const source = link.querySelector('img');
    const canvas = document.getElementById('rain-canvas').getBoundingClientRect();
    const frame = overlay.firstElementChild;
    const image = frame.firstElementChild;
    const from = start?.box || (returning ? canvas : card.box);
    const to = returning ? card.box : canvas;
    const distance = rect => Math.hypot(rect.width - to.width, rect.height - to.height);
    const fraction = start ? Math.min(1, distance(from) / (distance(returning ? canvas : card.box) || 1)) : 1;
    const timing = {
      duration: Math.max(145, (returning ? 450 : expandDuration) * fraction),
      easing: returning
        ? 'cubic-bezier(.28, .12, .24, 1)'
        : 'cubic-bezier(.22, .72, .18, 1)',
      fill: 'both'
    };

    const transform = getComputedStyle(source).transform;
    const zoom = returning || !transform || transform === 'none' ? 1 : new DOMMatrix(transform).a;
    const fit = Math.max(canvas.width / source.naturalWidth, canvas.height / source.naturalHeight);
    const width = source.naturalWidth * fit;
    const height = source.naturalHeight * fit;
    frame.style.width = canvas.width + 'px';
    frame.style.height = canvas.height + 'px';
    image.style.width = width + 'px';
    image.style.height = height + 'px';

    // Counter-scale the image as the clipping frame changes aspect ratio.
    const cardScale = zoom * Math.max(card.box.width / width, card.box.height / height);
    const startScale = start ? (start.imageScale ?? start.imageWidth / width) : returning ? 1.05 : cardScale;
    const endScale = returning ? cardScale : 1.05;
    const scales = [];
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const scale = startScale + (endScale - startScale) * t;
      const x = scale * canvas.width / (from.width + (to.width - from.width) * t);
      const y = scale * canvas.height / (from.height + (to.height - from.height) * t);
      scales.push({ transform: `scale(${x}, ${y})` });
    }
    image.animate(scales, timing);

    if (start) {
      overlay.animate([{ opacity: start.opacity }, { opacity: 1 }], { duration: 120 });
      frame.animate([{ filter: start.filter }, { filter: 'blur(0px)' }], { duration: 145 });
    } else if (!returning) {
      frame.animate([
        { filter: 'blur(0px)', easing: 'ease-out' },
        { filter: 'blur(6px)', offset: 0.25, easing: 'ease-in-out' },
        { filter: 'blur(0px)' }
      ], { duration: 400 });
    }

    const full = { clipPath: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)', borderRadius: '0px' };
    const bevel = rect => ({
      clipPath: rect.clipPath === 'none' ? full.clipPath : rect.clipPath,
      borderRadius: rect.borderRadius
    });
    frame.animate([start ? bevel(start) : returning ? full : bevel(card), returning ? bevel(card) : full], {
      duration: 145,
      delay: returning ? timing.duration - 145 : 0,
      easing: 'ease-in-out',
      fill: 'both'
    });
    const motion = frame.animate([from, to].map(rect => ({
      transform: `translate(${rect.left}px, ${rect.top}px) scale(${rect.width / canvas.width}, ${rect.height / canvas.height})`
    })), timing);

    if (returning) {
      // The list may still be detached while PJAX restores it.
      const followCard = () => {
        if (overlay !== layer) return;
        if (cover.isConnected) {
          const target = cover.getBoundingClientRect();
          const progress = motion.effect.getComputedTiming().progress;
          const dx = (target.left - to.left) * progress;
          const dy = (target.top - to.top) * progress;
          frame.style.translate = `${dx}px ${dy}px`;
        }
        requestAnimationFrame(followCard);
      };
      requestAnimationFrame(followCard);
    }
    return motion;
  }

  function reveal(overlay, duration = 180) {
    if (overlay !== layer) return;
    const fade = overlay.animate([{ opacity: getComputedStyle(overlay).opacity }, { opacity: 0 }], {
      duration, easing: 'ease-in-out', fill: 'forwards'
    });
    const done = () => {
      if (overlay !== layer) return;
      // Keep the click target alive if the fade ended between pointerdown and click.
      if (overlay.matches(':active')) return requestAnimationFrame(done);
      clearLayer();
    };
    fade.onfinish = done;
  }

  async function revealArticle(overlay, trip) {
    const { src, rainStart } = trip;
    const halfway = new Promise(resolve => setTimeout(resolve, Math.max(0, rainStart - performance.now())));
    await Promise.all([halfway, window.updateRainBannerBg?.(src)]);
    if (layer !== overlay || journey !== trip) return;
    document.getElementById('rain-canvas').dispatchEvent(
      new CustomEvent('cover-reveal', { detail: { rainStart } })
    );
    // The rain overlaps the zoom, while the heading and navigation keep their original timing.
    const remaining = Math.max(0, rainStart + expandDuration / 2 - performance.now());
    const entrances = trip.entryAnimations = [];
    const enter = (selector, distance, delay) => {
      entrances.push(document.querySelector(selector).animate([
        { opacity: 0, translate: '0 ' + distance + 'px' },
        { opacity: 1, translate: '0 0' }
      ], { delay: remaining + delay, duration: 620, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'backwards' }));
    };
    enter('#brand .pjax', 18, 135);
    enter('#nav', -12, 280);
    enter('#tool', -8, 280);
    // The header fills 85vh. Slide the waves and the page edge up together
    // so the white background stays below the waves on short and tall screens.
    for (const selector of ['#waves', 'main']) {
      entrances.push(document.querySelector(selector).animate([
        { translate: '0 15vh' },
        { translate: '0 0' }
      ], {
        delay: remaining + 410, duration: 620,
        easing: 'cubic-bezier(.22,.72,.18,1)', fill: 'backwards'
      }));
    }
    reveal(overlay, 320);
  }

  function stopEntry() {
    journey?.entryAnimations?.forEach(animation => animation.cancel());
    if (journey) journey.entryAnimations = null;
  }

  function expand(trip, start) {
    const overlay = createLayer(trip.src, false);
    const motion = animateCover(overlay, trip, false, start);
    trip.rainStart = performance.now() + motion.effect.getTiming().duration / 2;
    return overlay.lastElementChild.animate([{ opacity: start?.backdrop || 0 }, { opacity: 1 }],
      { duration: 150, fill: 'both' });
  }

  function cardTrip(link, home) {
    const image = link.querySelector('img');
    return {
      home, post: link.href, src: image.currentSrc, scroll: scrollY, link, card: measureCard(link),
      // Keep the live cards, including the selected sort, page and lazy-loaded images.
      list: [...document.querySelectorAll('#main > :not(script)')]
    };
  }

  function openCard(link) {
    const image = link.querySelector('img');
    if (!image?.naturalWidth || !image.currentSrc) return false;
    const pjax = window.pjax;
    const switching = layer && !layer.classList.contains('returning') && journey.link.isConnected;
    const start = journey?.link === link ? snapshot() : null;
    const home = switching ? journey.home : location.href;
    if (switching) pjax.abortRequest(pjax.request);
    stopEntry();
    const trip = journey = cardTrip(link, home);

    // Reserve the PJAX history entry immediately so Back works before the response.
    // Changing cards during the same pending navigation replaces that one entry.
    if (!switching) {
      history.replaceState({ ...history.state, url: home, title: document.title,
        uid: history.state?.uid || pjax.lastUid, scrollPos: [scrollX, scrollY] }, '', home);
    }
    // PJAX 0.2.8 compares its timestamp-based IDs to distinguish Back from Forward.
    const uid = switching ? pjax.lastUid : `pjax${Date.now()}_cover`;
    const state = { url: trip.post, title: link.title, uid, scrollPos: [0, 0] };
    if (switching) history.replaceState(state, '', trip.post);
    else history.pushState(state, '', trip.post);
    pjax.lastUid = pjax.maxUid = uid;

    const backdrop = expand(trip, start);
    const overlay = layer;
    backdrop.onfinish = () => {
      if (overlay === layer && journey === trip) {
        pjax.loadUrl(trip.post, { history: false, triggerElement: link });
      }
    };
    return true;
  }

  const page = document.getElementById('container');
  let pull;

  function resetPull() {
    if (!pull) return;
    clearTimeout(pull.timer);
    pull.rebound?.cancel();
    if (pull.bg) {
      pull.bg.remove();
      pull.cover.remove();
      page.classList.remove('cover-pulling');
      page.style.removeProperty('transform');
      page.style.removeProperty('clip-path');
    }
    pull = null;
  }

  function startPull(event, point) {
    if (!journey || layer || journey.link.isConnected || location.href !== journey.post ||
        scrollY > 0 || reducedMotion.matches || !page.querySelector('#main > .article.wrap') ||
        event.target.closest('#nav, #tool, a, button, input, select, textarea, [role="button"]')) return;
    if (pull?.rebound) resetPull();
    if (pull) return;
    pull = {
      x: point.clientX, y: point.clientY, last: event.timeStamp,
      distance: 0, speed: 0, threshold: Math.min(150, Math.max(90, innerHeight * .17))
    };
  }

  const crop = radius => `inset(0 0 calc(100% - 100vh) 0 round ${radius}px)`;

  function movePull(event, point) {
    if (!pull || pull.rebound || pull.released) return;
    const dx = point.clientX - pull.x;
    const dy = point.clientY - pull.y;
    if (!pull.bg) {
      if (Math.hypot(dx, dy) < 6) return;
      // Leave upward swipes and horizontal browser gestures to the browser.
      if (scrollY > 0 || dy < Math.abs(dx) * 1.2 || !event.cancelable) return resetPull();
      stopEntry();
      pull.bg = document.createElement('div');
      pull.bg.className = 'cover-pull-bg';
      pull.bg.style.backgroundImage = 'url(' + JSON.stringify(journey.src) + ')';
      document.body.append(pull.bg);
      // Animate opacity on a single layer, without invalidating the entire article.
      pull.cover = document.createElement('div');
      pull.cover.className = 'cover-pull-image';
      pull.cover.style.backgroundImage = pull.bg.style.backgroundImage;
      page.append(pull.cover);
      page.classList.add('cover-pulling');
    }
    if (event.cancelable) event.preventDefault();
    const distance = Math.max(0, dy - 6);
    const dt = Math.max(1, event.timeStamp - pull.last);
    const velocity = (distance - pull.distance) / dt;
    pull.speed = dt > 100 ? 0 : pull.speed + (velocity - pull.speed) * (1 - Math.exp(-dt / 35));
    pull.last = event.timeStamp;
    pull.distance = distance;

    // Resist long pulls so the cover stays in reach on small screens.
    const progress = 1 - Math.exp(-distance / pull.threshold);
    pull.scale = 1 - .32 * progress;
    const y = Math.min(pull.threshold * 1.4, innerHeight * .32) * progress;
    pull.radius = 34 * progress;
    page.style.transform = `translateY(${y}px) scale(${pull.scale})`;
    page.style.clipPath = crop(pull.radius);
    pull.cover.style.opacity = Math.min(1, (distance / pull.threshold) ** 1.5);
  }

  function endPull(event) {
    if (!pull || pull.rebound || pull.released) return;
    if (!pull.bg) return resetPull();
    const speed = event && event.timeStamp - pull.last < 90 ? pull.speed : 0;
    if (event && (pull.distance >= pull.threshold || (pull.distance > 45 && speed > .8))) {
      pull.released = true;
      pull.timer = setTimeout(resetPull, 1000);
      history.back();
      return;
    }
    pull.cover.animate([{ opacity: pull.cover.style.opacity }, { opacity: 0 }],
      { duration: 220, easing: 'ease-out', fill: 'forwards' });
    pull.rebound = page.animate([
      { transform: page.style.transform, clipPath: page.style.clipPath },
      { transform: 'translateY(0) scale(1)', clipPath: crop(0) }
    ], { duration: 320, easing: 'cubic-bezier(.2,.85,.25,1.08)', fill: 'forwards' });
    pull.rebound.onfinish = resetPull;
  }

  for (const surface of page.querySelectorAll('#header, #waves')) {
    surface.addEventListener('mousedown', event => {
      if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      startPull(event, event);
      if (pull) event.preventDefault();
    });
    surface.addEventListener('touchstart', event => {
      if (event.touches.length === 1) startPull(event, event.touches[0]);
      else endPull();
    }, { passive: true });
    surface.addEventListener('touchmove', event => {
      if (event.touches.length === 1) movePull(event, event.touches[0]);
      else endPull();
    }, { passive: false });
    surface.addEventListener('touchend', endPull);
    surface.addEventListener('touchcancel', () => endPull());
  }
  window.addEventListener('mousemove', event => {
    if (event.buttons & 1) movePull(event, event);
  });
  window.addEventListener('mouseup', event => {
    if (!event.button) endPull(event);
  });
  for (const type of ['blur', 'pagehide', 'resize', 'scroll']) window.addEventListener(type, resetPull);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') endPull();
  });

  function beginReturn(trip) {
    const start = pull?.bg ? {
      box: document.getElementById('rain-canvas').getBoundingClientRect(),
      imageScale: pull.scale * 1.05,
      clipPath: 'none', borderRadius: pull.radius + 'px', filter: 'none', opacity: 1, backdrop: 1
    } : snapshot();
    resetPull();
    stopEntry();
    const overlay = createLayer(trip.src, true);
    if (start) {
      // Reverse immediately, even if the article list is still loading.
      trip.shrink = animateCover(overlay, trip, true, start);
      overlay.lastElementChild.style.opacity = start.backdrop;
    } else {
      trip.shrink = null;
      overlay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-in-out' });
    }
    return overlay;
  }

  function finishReturn(overlay, trip) {
    if (layer !== overlay) return;
    if (!trip.link.getClientRects().length) return reveal(overlay);
    if (!trip.shrink) {
      trip.card = measureCard(trip.link);
      trip.shrink = animateCover(overlay, trip, true);
    }
    const backdrop = overlay.lastElementChild;
    backdrop.animate([{ opacity: getComputedStyle(backdrop).opacity }, { opacity: 0 }],
      { duration: 410, fill: 'forwards' });
    trip.shrink.finished.then(() => reveal(overlay));
  }

  function goBack() {
    if (layer.dataset.back) return;
    layer.dataset.back = 'true';
    history.back();
  }

  // The preview handler runs first and consumes clicks generated by a long press.
  document.addEventListener('click', event => {
    // The release after a drag is not a click on the page or returning cover.
    if (pull?.bg && event.detail && !event.target.closest('#nav, #tool, a, button')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || !window.pjax || !Element.prototype.animate ||
        reducedMotion.matches) return;
    if (layer?.contains(event.target) && journey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const returning = layer.classList.contains('returning');
      // The transition covers the whole window. Hit-test the visible cards underneath.
      const under = journey.link.isConnected && document.elementsFromPoint(event.clientX, event.clientY)
        .find(el => !layer.contains(el))?.closest(selector);
      if (under && under !== journey.link && under.origin === location.origin && !under.target && !under.hash) {
        openCard(under);
      } else if (!returning) {
        goBack();
      } else if (under || layer.firstElementChild.contains(event.target)) {
        if (journey.link.isConnected) openCard(journey.link);
        else history.forward();
      }
      return;
    }
    const link = event.target.closest(selector);
    if (!link || link.target || link.origin !== location.origin || link.hash) return;
    if (!openCard(link)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.repeat && layer && !layer.classList.contains('returning')) goBack();
  });

  // If the destination is still on screen, only undo the pending request and
  // animation. Let PJAX handle history normally once the page has changed.
  window.addEventListener('popstate', event => {
    if (!event.state || !journey || !layer) return;
    const returning = layer.classList.contains('returning');
    const onList = journey.link.isConnected;
    const cancelOpen = !returning && onList && location.href === journey.home;
    const cancelReturn = returning && !onList && location.href === journey.post;
    if (!cancelOpen && !cancelReturn) return;
    event.stopImmediatePropagation();
    window.pjax.abortRequest(window.pjax.request);
    window.pjax.lastUid = event.state.uid;
    if (onList) {
      finishReturn(beginReturn(journey), journey);
    } else if (journey.shrink) {
      expand(journey, snapshot());
      revealArticle(layer, journey);
    } else {
      layer.classList.remove('returning');
      reveal(layer);
    }
  }, true);

  window.addEventListener('pjax:send', event => {
    if (layer && event.triggerElement === journey?.link) return;
    if (event.backward && journey && location.href === journey.home && !reducedMotion.matches) {
      beginReturn(journey);
    } else if (event.forward && journey && location.href === journey.post && !reducedMotion.matches &&
               (!journey.link.isConnected || journey.link.getClientRects().length)) {
      if (journey.link.isConnected) {
        journey.scroll = scrollY;
        journey.card = measureCard(journey.link);
      }
      expand(journey, snapshot());
    } else {
      resetPull();
      stopEntry();
      clearLayer();
      // A title or "more" link on the same card has the same return target.
      const trigger = event.triggerElement;
      const link = trigger?.closest?.('article')?.querySelector(selector);
      journey = link && link.href === trigger.href && link.querySelector('img')?.naturalWidth
        ? cardTrip(link, location.href) : null;
    }
  }, true);

  window.addEventListener('pjax:success', () => {
    if (!layer || !journey) return;
    const overlay = layer;
    const trip = journey;
    if (!overlay.classList.contains('returning')) {
      // PJAX writes the outgoing list offset into the pre-created post entry.
      // A subsequent Forward should land on the banner, not mid-article.
      history.replaceState({ ...history.state, title: document.title, scrollPos: [0, 0] }, '');
      window.scrollTo(0, 0);
      revealArticle(overlay, trip);
      return;
    }

    const main = document.getElementById('main');
    if (!main.querySelector('.index')) return clearLayer();
    if (!trip.shrink) overlay.getAnimations().forEach(animation => animation.finish());
    trip.link.closest('.index').classList.add('restored');
    main.replaceChildren(...trip.list);
    requestAnimationFrame(() => {
      if (layer !== overlay) return;
      window.scrollTo({ top: trip.scroll, left: 0, behavior: 'instant' });
      finishReturn(overlay, trip);
    });
  }, true);

  window.addEventListener('pjax:error', clearLayer);
  window.addEventListener('pagehide', clearLayer);
})();
