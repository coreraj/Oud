(() => {
  const script = document.getElementById('OudFlyCartScript');
  const iconSource = script?.dataset.icon || '';
  const duration = Number(script.dataset.duration) || 700;
  const size = Number(script.dataset.size) || 56;
  const autoOpen = script.dataset.open === 'true';
  const bounceEnabled = script.dataset.bounce === 'true';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const forms = new WeakMap();
  const confirmedCarts = new WeakSet();
  const moving = new Set();
  const bouncing = new WeakMap();
  const cartSelector = '[data-oud-fly-cart-target]';
  const headerOffsets = new WeakMap();
  const productSurface = '.hdt-card-product, .p-card, .hdt-quick-add-modal, .hdt-quick-view-modal, .oud-tp, .oudcart__rec';

  function target() {
    const control = document.querySelector('[data-oud-fly-cart-target="primary"]')
      || document.querySelector(cartSelector);
    const header = control?.closest('header, hdt-sticky-header');
    const icon = control && ([...control.querySelectorAll('svg')].find(svg => svg.getClientRects().length) || control);
    const box = icon?.getBoundingClientRect();
    const headerBox = header?.getBoundingClientRect();

    if (box?.width && box.height && headerBox?.height) {
      const x = box.left + box.width / 2;
      const top = box.top + box.height / 2 - headerBox.top;
      if (x >= 0 && x < innerWidth && top >= 0 && top <= headerBox.height) {
        headerOffsets.set(control, { right: innerWidth - x, top });
      }
    }

    const point = icon && visibleCenter(icon);
    if (point) return { icon, point };

    // A translated or scrolled-out header still gives the icon's position within its row.
    const offset = headerOffsets.get(control);
    return {
      icon: null,
      point: {
        x: Math.max(0, innerWidth - (offset?.right ?? 34)),
        y: Math.min(innerHeight / 2, offset?.top ?? 32)
      }
    };
  }

  function visibleCenter(icon) {
    const control = icon.closest(cartSelector);
    if (!control || control.closest('[hidden], [inert], [aria-hidden="true"]')) return null;
    const box = icon.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    if (!box.width || !box.height || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
    if (getComputedStyle(icon).visibility !== 'visible'
      || icon.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return null;
    const hit = document.elementFromPoint(x, y);
    if (!control.contains(hit)) return null;
    return { x, y };
  }

  function bezier(progress, x1, y1, x2, y2) {
    if (progress === 0 || progress === 1) return progress;
    const cubic = (t, a, b) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
    let low = 0;
    let high = 1;
    for (let step = 0; step < 12; step++) {
      const middle = (low + high) / 2;
      if (cubic(middle, x1, x2) < progress) low = middle;
      else high = middle;
    }
    return cubic((low + high) / 2, y1, y2);
  }

  function start(trigger) {
    if (!trigger || trigger.disabled) return null;
    const surface = trigger.closest(productSurface);
    const image = surface?.querySelector(
      '.p-card__media img, .hdt-card-product__media--main, hdt-variant-preview-img img, [data-main-image], .hdt-product__media-item.is-selected img'
    ) || surface?.querySelector('img');
    const source = iconSource || trigger.dataset.oudFlyImage || image?.currentSrc || image?.src;
    const task = { trigger, finished: Promise.resolve(null), cancel() {} };
    if (!source || reducedMotion.matches || document.hidden || document.querySelector('#CartDrawer[open]')) return task;

    let destination = target();
    const originRect = trigger.getBoundingClientRect();
    const startX = originRect.left + originRect.width / 2;
    const startY = originRect.top + originRect.height / 2;
    const thumbnail = document.createElement('img');
    thumbnail.className = 'oud-fly-thumbnail';
    thumbnail.alt = '';
    thumbnail.setAttribute('aria-hidden', 'true');
    thumbnail.style.width = thumbnail.style.height = `${size}px`;
    thumbnail.src = source;
    document.body.append(thumbnail);

    let frame;
    let resolve;
    let ended = false;
    let previousPoint;
    let correction;
    const done = new Promise(callback => { resolve = callback; });
    task.finished = done;
    moving.add(done);
    const timeout = setTimeout(() => finish(null), duration + 250);

    function finish(arrival) {
      if (ended) return;
      ended = true;
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      thumbnail.remove();
      moving.delete(done);
      resolve(arrival);
    }
    task.cancel = () => finish(null);
    task.image = thumbnail;
    thumbnail.addEventListener('error', task.cancel, { once: true });
    const started = performance.now();
    function draw(now) {
      const progress = Math.min(1, Math.max(0, (now - started) / duration));
      if (document.hidden || reducedMotion.matches) return finish(null);
      const previousDestination = destination?.icon;
      const point = previousDestination && visibleCenter(previousDestination);
      if (point) destination.point = point;
      else destination = target();
      const retargeted = destination?.icon !== previousDestination;
      const end = destination.point;
      const horizontal = bezier(progress, 0, -.1, 1, .32);
      const vertical = bezier(progress, 0, .92, .92, 1.04);
      const shrink = bezier(progress, .86, .08, .98, .98);
      const lift = Math.min(48, Math.hypot(end.x - startX, end.y - startY) * .18);
      let x = startX + (end.x - startX) * horizontal;
      let y = startY + (end.y - startY) * vertical - Math.sin(Math.PI * progress) * lift;
      if (retargeted && previousPoint && progress < 1) {
        correction = { x: previousPoint.x - x, y: previousPoint.y - y, progress };
      }
      if (correction) {
        const remaining = (1 - progress) / (1 - correction.progress);
        x += correction.x * remaining;
        y += correction.y * remaining;
      }
      previousPoint = { x, y };
      const scale = 1 - (1 - 10 / size) * shrink;
      thumbnail.style.transform = `translate3d(${x - size / 2}px, ${y - size / 2}px, 0) scale(${scale})`;
      const emerge = Math.min(1, progress * 14);
      thumbnail.style.opacity = emerge;
      if (progress === 1) finish(destination);
      else frame = requestAnimationFrame(draw);
    }
    draw(started);
    return task;
  }

  async function complete(task, item) {
    if (!iconSource) {
      const actual = item?.featured_image?.url || item?.image;
      if (actual && task.image?.isConnected && actual !== task.image.src) task.image.src = actual;
    }
    const arrival = await task.finished;
    if (!arrival?.icon?.animate || !bounceEnabled || reducedMotion.matches || !visibleCenter(arrival.icon)) return;
    bouncing.get(arrival.icon)?.cancel();
    const bounce = arrival.icon.animate([
      { scale: '1' }, { scale: '1.15', offset: .4 }, { scale: '.98', offset: .75 }, { scale: '1' }
    ], { duration: 200, easing: 'ease-out' });
    bouncing.set(arrival.icon, bounce);
    const finished = bounce.finished.catch(() => {});
    moving.add(finished);
    await finished;
    moving.delete(finished);
    if (bouncing.get(arrival.icon) === bounce) bouncing.delete(arrival.icon);
  }

  async function waitForMotion() {
    while (moving.size) await Promise.all([...moving]);
  }

  // Native forms keep ownership of validation, request payloads and Shopify events.
  document.addEventListener('submit', event => {
    const form = event.target;
    if (!form.matches?.('form[is="hdt-product-form"], form[is="hdt-product-form-bundle"]')) return;
    const button = event.submitter || form.querySelector('[name="add"]');
    if (!button || button.name !== 'add' || button.disabled || !form.checkValidity()) return;
    if (!button.hasAttribute('data-oud-fly-add') && !form.closest(productSurface)) return;
    const task = start(button);
    if (!task) return;
    task.variant = form.elements.namedItem('id')?.value;
    const queue = forms.get(form) || [];
    queue.push(task);
    forms.set(form, queue);
    task.expiry = setTimeout(() => forget(form, task), 20000);
  }, true);

  function forget(form, task) {
    const queue = forms.get(form);
    if (!queue?.includes(task)) return;
    queue.splice(queue.indexOf(task), 1);
    clearTimeout(task.expiry);
    if (!queue.length) forms.delete(form);
  }

  function takeFormTask(event) {
    const form = event.target.closest?.('form');
    const queue = forms.get(form);
    if (!queue?.length) return null;
    const item = event.detail?.items?.[0];
    const variant = item?.variant_id || item?.id;
    const task = queue.find(entry => String(entry.variant) === String(variant)) || queue[0];
    forget(form, task);
    return task;
  }

  document.addEventListener('cart:add:error', event => takeFormTask(event)?.cancel(), true);
  window.OudFlyCart = {
    start, complete, takeFormTask, waitForMotion, autoOpen,
    markCart(cart) { if (cart) confirmedCarts.add(cart); },
    ownsCart(cart) { return confirmedCarts.has(cart); }
  };
})();
