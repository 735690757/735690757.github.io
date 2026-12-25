(() => {
  const covers = '.index .segments > .item > .cover, .index .post-item-cover';
  const holdDelay = 380;
  let press;
  let suppressClick;

  // Only copy text into the preview. Article scripts, embeds and images stay inert.
  async function loadIntro(url, body, title, signal) {
    const response = await fetch(url, { signal });
    if (!response.ok) return;
    const source = document.createElement('template');
    source.innerHTML = await response.text();
    const article = source.content.querySelector('[itemprop="articleBody"]');
    if (!article || signal.aborted) return;

    const intro = document.createDocumentFragment();
    for (const block of article.children) {
      if (!block.matches('h1,h2,h3,h4,h5,h6,p,pre,blockquote,ol,ul')) continue;
      const text = block.textContent.trim();
      if (!text || text === title) continue;
      let tag = 'p';
      if (block.matches('pre')) tag = 'pre';
      if (block.matches('h1,h2,h3,h4,h5,h6')) tag = 'h3';
      const line = document.createElement(tag);
      line.textContent = text.length > 600 ? text.slice(0, 600) + '…' : text;
      intro.append(line);
      if (intro.childElementCount === 8) break;
    }
    if (intro.childElementCount) body.replaceChildren(intro);
  }

  function showPreview() {
    const { cover, x, y } = press;
    const article = cover.closest('article');
    const template = document.getElementById('post-preview-template');
    if (!cover.isConnected || !template) return;

    const preview = template.content.firstElementChild.cloneNode(true);
    const title = article.querySelector('h3').textContent.trim();
    const date = article.querySelector('time, .item-icon');
    const category = article.querySelector('.meta.footer a, .post-item-cats span:last-child');
    const image = cover.querySelector('img');
    preview.querySelector('img').src = image.currentSrc || image.dataset.src || image.src;
    preview.querySelector('h2').textContent = title;
    preview.querySelector('small').textContent = [date, category]
      .filter(Boolean).map(el => el.textContent.trim()).join('  ·  ');

    const body = preview.querySelector('.post-preview-body');
    body.textContent = article.querySelector('.excerpt, .post-item-excerpt').textContent.trim();
    preview.style.setProperty('--from-x', (x - innerWidth / 2) * 0.16 + 'px');
    preview.style.setProperty('--from-y', (y - innerHeight / 2) * 0.16 + 'px');
    document.body.append(preview);
    press.preview = preview;
    suppressClick = cover;
    cover.setPointerCapture(press.id);

    const link = cover.closest('a') || cover.querySelector('a');
    if (link && link.origin === location.origin) {
      press.controller = new AbortController();
      loadIntro(link.href, body, title, press.controller.signal).catch(() => {
        // Keep the card excerpt if the post is unavailable or the press ended.
      });
    }
  }

  function dismiss() {
    if (!press) return;
    const { cover, timer, preview, controller } = press;
    clearTimeout(timer);
    cover.classList.remove('is-pressing');
    if (controller) controller.abort();
    if (preview) {
      preview.classList.add('is-leaving');
      setTimeout(() => preview.remove(), 160);
    }
    press = null;
  }

  document.addEventListener('pointerdown', event => {
    dismiss();
    suppressClick = null;
    const cover = event.target.closest(covers);
    if (!cover || !event.isPrimary || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;

    cover.classList.add('is-pressing');
    press = {
      cover, id: event.pointerId, x: event.clientX, y: event.clientY,
      timer: setTimeout(showPreview, holdDelay)
    };
  }, true);

  document.addEventListener('pointermove', event => {
    if (!press || event.pointerId !== press.id || press.preview) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) dismiss();
  }, true);

  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, event => {
      if (press && event.pointerId === press.id) dismiss();
    }, true);
  }

  // Intercept the synthetic click before the link or PJAX sees a completed hold.
  document.addEventListener('click', event => {
    if (suppressClick && event.detail && suppressClick.contains(event.target)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressClick = null;
    }
  }, true);

  document.addEventListener('contextmenu', event => {
    if (press && press.cover.contains(event.target)) event.preventDefault();
  });
  document.addEventListener('dragstart', event => {
    if (event.target.closest(covers)) event.preventDefault();
  });
  for (const type of ['blur', 'pagehide', 'pjax:send', 'scroll']) {
    window.addEventListener(type, dismiss);
  }
})();
