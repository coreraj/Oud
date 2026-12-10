(() => {
  function connect(drawer) {
    if (drawer.dataset.connected) return;
    drawer.dataset.connected = 'true';

    const find = name => drawer.querySelector(`[data-oc-${name}]`);
    const items = find('items');
    const checkout = find('checkout');
    const progress = find('progress');
    const sparkles = find('sparkles');
    const count = find('count');
    const pending = new Map();
    const markup = new WeakMap();
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const closeButton = drawer.querySelector('[autofocus]');
    const connections = new AbortController();
    const options = { signal: connections.signal };
    let cart;
    let reading;
    let writing = false;
    let syncNeeded = false;
    let retryNeeded = false;
    let errorMessage = '';
    let activeChange;
    let refreshScheduled = false;
    let firstItemPending = false;
    let lastCount = Number(count.textContent);
    let sparkleTimer;
    let formatter;
    let formattedCurrency;
    let pendingOpen;

    const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);

    function money(cents) {
      const currency = cart?.currency || drawer.dataset.currency || 'INR';
      if (formattedCurrency !== currency) {
        formatter = new Intl.NumberFormat(document.documentElement.lang || 'en-IN', {
          style: 'currency', currency
        });
        formattedCurrency = currency;
      }
      return formatter.format(cents / 100);
    }

    function renderLine(item) {
      const name = escape(item.product_title);
      const url = escape(item.url);
      const variant = item.variant_title === 'Default Title' ? '' : item.variant_title;
      const plan = item.selling_plan_allocation?.selling_plan?.name;
      const properties = Object.entries(item.properties || {})
        .filter(([key, value]) => !key.startsWith('_') && value !== null && value !== '')
        .map(([key, value]) => `${key}: ${value}`);
      const details = [variant, plan, ...properties].filter(Boolean);
      const image = item.image ? new URL(item.image, location.origin) : null;
      image?.searchParams.set('width', '180');
      const original = item.original_line_price > item.final_line_price
        ? `<s>${escape(money(item.original_line_price))}</s>` : '';
      const badges = (item.line_level_discount_allocations || [])
        .map(allocation => `<span>${escape(allocation.discount_application.title)}</span>`).join('');

      return `<article class="oudcart__item" data-key="${escape(item.key)}">
        <a class="oudcart__image" href="${url}" tabindex="-1" aria-hidden="true">
          ${image ? `<img src="${escape(image.href)}" alt="" width="180" height="180">` : ''}
        </a>
        <div class="oudcart__item-info">
          <a class="oudcart__name" href="${url}">${name}</a>
          ${details.map(detail => `<p>${escape(detail)}</p>`).join('')}
          ${badges ? `<div class="oudcart__badges">${badges}</div>` : ''}
          <div class="oudcart__item-bottom">
            <div class="oudcart__qty" role="group" aria-label="Quantity for ${name}">
              <button type="button" data-oc-quantity="decrease" aria-label="Decrease quantity for ${name}">−</button>
              <span data-oc-line-quantity>${item.quantity}</span>
              <button type="button" data-oc-quantity="increase" aria-label="Increase quantity for ${name}">+</button>
            </div>
            <div class="oudcart__lineprice">${original}<strong>${escape(money(item.final_line_price))}</strong></div>
          </div>
          <button type="button" class="oudcart__remove" data-oc-quantity="remove" aria-label="Remove ${name}">Remove</button>
        </div>
      </article>`;
    }

    function showState() {
      const hasItems = Boolean(cart?.item_count);
      const busy = writing || Boolean(reading);
      find('loading').hidden = Boolean(cart) || Boolean(errorMessage);
      find('error').hidden = !errorMessage;
      find('error-text').textContent = errorMessage;
      find('retry').hidden = !retryNeeded || busy;
      find('empty').hidden = !cart || hasItems;
      find('footer').hidden = !hasItems;
      if (find('recs')) find('recs').hidden = !cart;
      drawer.toggleAttribute('data-busy', busy);
      items.setAttribute('aria-busy', String(busy));
      checkout.disabled = writing || pending.size > 0 || retryNeeded || !cart;
      for (const control of drawer.querySelectorAll('[data-oc-add]')) {
        control.setAttribute('aria-disabled', String(writing || retryNeeded || !cart));
      }
      for (const control of items.querySelectorAll('[data-oc-quantity]')) {
        control.setAttribute('aria-disabled', String(retryNeeded));
      }
      if (pendingOpen && retryNeeded) pendingOpen = null;
      if (pendingOpen && !busy && !syncNeeded && !refreshScheduled && cart?.item_count) {
        const trigger = pendingOpen;
        pendingOpen = null;
        if (!drawer.open) window.OudCart.open(trigger, true);
      }
    }

    function render(nextCart) {
      const focused = document.activeElement;
      const activeLine = focused?.closest('[data-line]');
      const activeAction = focused?.dataset.ocQuantity;
      cart = nextCart;
      const existing = new Map([...items.children].map(line => [line.dataset.key, line]));
      const template = document.createElement('template');
      cart.items.forEach((item, index) => {
        const html = renderLine(item);
        const previous = existing.get(item.key);
        let line = previous;
        if (!line || markup.get(line) !== html) {
          template.innerHTML = html;
          line = template.content.firstElementChild;
          markup.set(line, html);
          previous?.replaceWith(line);
        }
        existing.delete(item.key);
        line.dataset.line = index;
        if (items.children[index] !== line) items.insertBefore(line, items.children[index] || null);
      });
      existing.forEach(line => line.remove());
      preview();
      if (lastCount === 0 && cart.item_count > 0) firstItemPending = true;
      if (!cart.item_count) firstItemPending = false;
      lastCount = cart.item_count;
      celebrate();
      count.textContent = cart.item_count;
      find('subtotal').textContent = money(cart.original_total_price);
      find('total').textContent = money(cart.total_price);
      const savings = cart.original_total_price - cart.total_price;
      const titles = [...new Set([
        ...(cart.cart_level_discount_applications || []).map(offer => offer.title),
        ...(cart.discount_codes || []).filter(code => code.applicable).map(code => code.code)
      ])];
      find('discounts').innerHTML = savings > 0 || titles.length ? `
        <div class="oudcart__row oudcart__savings">
          <span>Discounts${titles.length ? `<small>${titles.map(escape).join(' · ')}</small>` : ''}</span>
          ${savings > 0 ? `<span>−${escape(money(savings))}</span>` : ''}
        </div>` : '';
      if (progress) {
        const threshold = Number(progress.dataset.threshold);
        const remaining = Math.max(0, threshold - cart.total_price);
        progress.hidden = !cart.item_count || cart.currency !== progress.dataset.currency;
        progress.querySelector('progress').value = Math.min(100, cart.total_price / threshold * 100);
        find('progress-text').textContent = remaining
          ? progress.dataset.remaining.replace('{amount}', money(remaining))
          : progress.dataset.success;
      }
      document.querySelectorAll('hdt-cart-count, .oth-count').forEach(counter => {
        counter.textContent = cart.item_count;
      });
      document.querySelectorAll('.oth-action[data-oc-open]').forEach(trigger => {
        trigger.setAttribute('aria-label', `Cart, ${cart.item_count} items`);
      });
      showState();
      if (activeLine && activeAction && drawer.open) {
        const lines = [...items.children].filter(line => !line.hidden);
        const line = lines.find(element => element.dataset.key === activeLine.dataset.key)
          || lines[Math.min(Number(activeLine.dataset.line), lines.length - 1)];
        (line?.querySelector(`[data-oc-quantity="${activeAction}"]`) || closeButton).focus({ preventScroll: true });
      }
    }

    async function request(endpoint, payload, signal) {
      const response = await fetch(drawer.dataset.route + 'cart' + endpoint + '.js', {
        cache: 'no-store',
        signal,
        ...(payload ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        } : {})
      });
      const result = await response.json();
      if (!response.ok) {
        const message = result.description || result.message;
        throw new Error(typeof message === 'string' ? message : 'Shopify could not update your cart.');
      }
      return result;
    }

    async function refresh() {
      if (writing || reading || connections.signal.aborted) return;
      const controller = new AbortController();
      reading = controller;
      const timeout = setTimeout(() => controller.abort(), 10000);
      errorMessage = '';
      showState();
      try {
        const result = await request('', null, controller.signal);
        if (reading !== controller) return;
        retryNeeded = false;
        render(result);
      } catch {
        if (reading !== controller) return;
        errorMessage = 'Your cart could not be loaded. Please try again.';
        retryNeeded = true;
      } finally {
        clearTimeout(timeout);
        if (reading === controller) {
          reading = null;
          showState();
        }
      }
    }

    function receive(event) {
      const incoming = event.detail?.cart;
      if (event.detail?.baseEvent === 'oudcart:change' || event.detail?.flight) return;
      if (writing) {
        syncNeeded = true;
        return;
      }
      if (!incoming) {
        if (drawer.open) scheduleRefresh();
        return;
      }
      reading?.abort();
      reading = null;
      retryNeeded = false;
      errorMessage = '';
      render(incoming);
    }

    function scheduleRefresh() {
      if (refreshScheduled) return;
      refreshScheduled = true;
      queueMicrotask(() => {
        refreshScheduled = false;
        if (writing) {
          syncNeeded = true;
          return;
        }
        reading?.abort();
        reading = null;
        refresh();
      });
    }

    function celebrate() {
      if (!firstItemPending || !drawer.open) return;
      firstItemPending = false;
      if (motion.matches) return;
      clearTimeout(sparkleTimer);
      sparkles.replaceChildren();
      const burst = document.createDocumentFragment();
      for (let index = 0; index < 12; index++) {
        const spark = document.createElement('span');
        const angle = index * Math.PI / 6;
        const distance = 35 + index % 4 * 15;
        spark.className = 'oudcart__sparkle';
        spark.style.setProperty('--x', `${Math.cos(angle) * distance}px`);
        spark.style.setProperty('--y', `${Math.sin(angle) * distance * .55}px`);
        spark.style.setProperty('--size', `${7 + index % 4 * 2}px`);
        spark.style.setProperty('--delay', `${index % 4 * 28}ms`);
        spark.style.setProperty('--spark', ['var(--oc-accent)', '#7ba881', '#c9a963'][index % 3]);
        burst.append(spark);
      }
      sparkles.append(burst);
      sparkleTimer = setTimeout(() => sparkles.replaceChildren(), 780);
    }

    function signature(item) {
      const properties = Object.entries(item.properties || {}).sort(([a], [b]) => a.localeCompare(b));
      return JSON.stringify([item.variant_id, item.selling_plan_allocation?.selling_plan?.id, properties]);
    }

    function findLine(change) {
      const exact = cart.items.find(item => item.key === change.key);
      if (exact) return exact;
      const matches = cart.items.filter(item => signature(item) === change.signature);
      return matches.length === 1 ? matches[0] : null;
    }

    function preview() {
      for (const line of items.children) {
        const item = cart.items[Number(line.dataset.line)];
        const queued = pending.get(item.key)
          || [...pending.values()].find(change => findLine(change) === item);
        const change = queued || (activeChange && findLine(activeChange) === item ? activeChange : null);
        const quantity = change?.quantity ?? item.quantity;
        line.hidden = quantity === 0;
        line.toggleAttribute('data-pending', Boolean(change));
        line.querySelector('[data-oc-line-quantity]').textContent = quantity;
      }
    }

    function queueQuantity(item, action, button) {
      const queued = [...pending.values()].find(change => findLine(change) === item);
      const current = queued || (activeChange && findLine(activeChange) === item ? activeChange : null);
      const initial = current?.quantity ?? item.quantity;
      const { min = 1, increment = 1, max } = item.quantity_rule || {};
      let quantity = 0;
      if (action === 'increase') {
        quantity = initial + increment;
        if (max != null && quantity > max) return;
      } else if (action === 'decrease' && initial > min) {
        quantity = Math.max(min, initial - increment);
      }
      if (queued) pending.delete(queued.key);
      pending.set(item.key, { key: item.key, signature: signature(item), quantity });
      preview();
      if (quantity === 0 && document.activeElement === button) {
        const next = [...items.children].find(line => !line.hidden);
        (next?.querySelector('.oudcart__name') || closeButton).focus({ preventScroll: true });
      }
      flushQuantities();
    }

    function flushQuantities() {
      if (writing || retryNeeded || connections.signal.aborted) return;
      for (const [key, change] of pending) {
        pending.delete(key);
        const item = findLine(change);
        if (!item || item.quantity === change.quantity) continue;
        activeChange = change;
        mutate('/change', { id: item.key, quantity: change.quantity });
        return;
      }
      preview();
      showState();
    }

    async function mutate(endpoint, payload) {
      if (!cart || writing || retryNeeded || connections.signal.aborted) return;
      reading?.abort();
      reading = null;
      writing = true;
      errorMessage = '';
      find('status').textContent = 'Updating cart…';
      showState();
      try {
        const sections = [];
        document.dispatchEvent(new CustomEvent('cart:push:section.id', { detail: { sections } }));
        if (sections.length) {
          const cartSection = document.querySelector('#CartPage-Form')?.getAttribute('section-id');
          const requested = [...new Set([cartSection, ...sections].filter(Boolean))];
          payload.sections = requested.slice(0, 5);
        }
        const signal = AbortSignal.any([connections.signal, AbortSignal.timeout(12000)]);
        const result = await request(endpoint, payload, signal);
        const nextCart = endpoint === '/add' ? await request('', null, signal) : result;
        if (connections.signal.aborted) return;
        nextCart.sections = result.sections || {};
        activeChange = null;
        render(nextCart);
        find('status').textContent = `Cart updated. Estimated total ${money(cart.total_price)}.`;
        document.dispatchEvent(new CustomEvent('cart:change', {
          detail: { baseEvent: 'oudcart:change', cart }
        }));
      } catch (error) {
        if (connections.signal.aborted) return;
        activeChange = null;
        pending.clear();
        preview();
        errorMessage = error.name === 'TimeoutError'
          ? 'The update took too long. Refresh your cart to check its status.'
          : error.message;
        find('status').textContent = '';
        retryNeeded = true;
      } finally {
        writing = false;
        if (!connections.signal.aborted) {
          showState();
          if (errorMessage) find('error').scrollIntoView({ block: 'nearest' });
          flushQuantities();
          if (!writing && syncNeeded && !retryNeeded) {
            syncNeeded = false;
            refresh();
          }
        }
      }
    }

    drawer.addEventListener('click', event => {
      if (event.target === drawer) {
        drawer.close();
        return;
      }
      const button = event.target.closest('button');
      if (!button) return;
      if (button.matches('[data-oc-retry]')) {
        refresh();
        return;
      }
      if (!cart || retryNeeded) return;
      if (button === checkout && !checkout.disabled) location.assign(checkout.dataset.url);
      if (button.hasAttribute('data-oc-add') && !writing) {
        mutate('/add', { id: Number(button.dataset.ocAdd), quantity: 1 });
      }
      const action = button.dataset.ocQuantity;
      if (action) {
        const item = cart.items[Number(button.closest('[data-line]').dataset.line)];
        if (item) queueQuantity(item, action, button);
      }
    }, options);

    async function finishFlight(flight, item, confirmed) {
      const animation = window.OudFlyCart;
      if (!confirmed) scheduleRefresh();
      await animation.complete(flight, item);
      await animation.waitForMotion();
      if (!animation.autoOpen || drawer.open || connections.signal.aborted || retryNeeded) return;
      pendingOpen = flight.trigger;
      showState();
    }

    drawer.addEventListener('oudcart:open', event => {
      celebrate();
      if (!event.detail?.synced) refresh();
    }, options);
    document.addEventListener('cart:change', receive, options);
    document.addEventListener('cart:updated', receive, options);
    document.addEventListener('cart:refresh', receive, options);
    document.addEventListener('variant:add', event => {
      const action = event.detail?.actionAfterATC || window.themeHDN?.settings?.actionAfterATC;
      const flight = window.OudFlyCart?.takeFormTask(event);
      if (flight && !action?.startsWith('go_')) {
        window.OudFlyCart.markCart(event.detail?.cart);
        finishFlight(flight, event.detail?.items?.[0], Boolean(event.detail?.cart));
        return;
      }
      flight?.cancel();
      if (!drawer.open && action === 'open_cart_drawer') window.OudCart.open();
      else scheduleRefresh();
    }, options);
    document.addEventListener('oud:cart:added', event => {
      if (event.detail?.flight) {
        finishFlight(event.detail.flight, event.detail.item, false);
        return;
      }
      if (!drawer.open && event.detail?.open) window.OudCart.open();
      else scheduleRefresh();
    }, options);
    document.addEventListener('shopify:section:unload', event => {
      if (!event.target.contains(drawer)) return;
      if (drawer.open) drawer.close();
      const controller = reading;
      reading = null;
      controller?.abort();
      clearTimeout(sparkleTimer);
      connections.abort();
    }, options);

    showState();
    if (drawer.open) refresh();
  }

  const drawer = document.getElementById('CartDrawer');
  if (drawer) connect(drawer);
  if (window.Shopify?.designMode) {
    document.addEventListener('shopify:section:load', event => {
      const updatedDrawer = event.target.querySelector('#CartDrawer');
      if (updatedDrawer) connect(updatedDrawer);
    });
  }
})();
