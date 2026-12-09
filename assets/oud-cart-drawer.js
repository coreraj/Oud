(() => {
  function connect(drawer) {
    if (drawer.dataset.connected) return;
    drawer.dataset.connected = 'true';

    const find = name => drawer.querySelector(`[data-oc-${name}]`);
    const items = find('items');
    const checkout = find('checkout');
    const discount = find('discount');
    const progress = find('progress');
    const closeButton = drawer.querySelector('[autofocus]');
    const connections = new AbortController();
    const options = { signal: connections.signal };
    let cart;
    let reading;
    let writing = false;
    let syncNeeded = false;
    let retryNeeded = false;
    let errorMessage = '';

    const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);

    function money(cents) {
      const currency = cart?.currency || drawer.dataset.currency || 'INR';
      return new Intl.NumberFormat(document.documentElement.lang || 'en-IN', {
        style: 'currency', currency
      }).format(cents / 100);
    }

    function renderLine(item, index) {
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

      return `<article class="oudcart__item" data-line="${index}" data-key="${escape(item.key)}">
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
              <span>${item.quantity}</span>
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
      if (find('offers')) find('offers').hidden = !hasItems;
      if (find('recs')) find('recs').hidden = !cart;
      drawer.toggleAttribute('data-busy', busy);
      items.setAttribute('aria-busy', String(busy));
      checkout.disabled = busy || retryNeeded;
      // Keep controls focusable while Shopify is working.
      for (const control of drawer.querySelectorAll('[data-oc-quantity], [data-oc-add], [data-oc-offer], [data-oc-discount] button')) {
        control.setAttribute('aria-disabled', String(busy || retryNeeded));
      }
    }

    function render(nextCart) {
      const focused = document.activeElement;
      const activeLine = focused?.closest('[data-line]');
      const activeAction = focused?.dataset.ocQuantity;
      cart = nextCart;
      items.innerHTML = cart.items.map(renderLine).join('');
      find('count').textContent = cart.item_count;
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
        const lines = [...items.children];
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
      if (writing || reading) return;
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
      if (event.detail?.baseEvent === 'oudcart:change') return;
      if (writing) {
        syncNeeded = true;
        return;
      }
      if (!incoming) {
        if (drawer.open) {
          reading?.abort();
          reading = null;
          refresh();
        }
        return;
      }
      reading?.abort();
      reading = null;
      retryNeeded = false;
      errorMessage = '';
      render(incoming);
    }

    async function mutate(endpoint, payload, success) {
      if (!cart || writing || reading || retryNeeded) return;
      writing = true;
      errorMessage = '';
      showState();
      try {
        const sections = [];
        document.dispatchEvent(new CustomEvent('cart:push:section.id', { detail: { sections } }));
        if (sections.length) {
          const cartSection = document.querySelector('#CartPage-Form')?.getAttribute('section-id');
          const requested = [...new Set([cartSection, ...sections].filter(Boolean))];
          payload.sections = requested.slice(0, 5);
        }
        const result = await request(endpoint, payload, AbortSignal.timeout(12000));
        const nextCart = endpoint === '/add' ? await request('', null, AbortSignal.timeout(10000)) : result;
        nextCart.sections = result.sections || {};
        render(nextCart);
        success?.(nextCart);
        find('status').textContent = `Cart updated. Estimated total ${money(cart.total_price)}.`;
        document.dispatchEvent(new CustomEvent('cart:change', {
          detail: { baseEvent: 'oudcart:change', cart }
        }));
      } catch (error) {
        errorMessage = error.name === 'TimeoutError'
          ? 'The update took too long. Refresh your cart to check its status.'
          : error.message;
        retryNeeded = true;
      } finally {
        writing = false;
        showState();
        if (errorMessage) find('error').scrollIntoView({ block: 'nearest' });
        if (syncNeeded && !retryNeeded) refresh();
        syncNeeded = false;
      }
    }

    function applyDiscount(value) {
      const code = value.trim();
      if (!code || writing || reading || retryNeeded) return;
      const previousCodes = (cart?.discount_codes || []).filter(entry => entry.applicable).map(entry => entry.code);
      const codes = [...new Set([...previousCodes, code])];
      const message = find('discount-message');
      message.textContent = '';
      mutate('/update', { discount: codes.join(',') }, updated => {
        const sameCode = value => value?.toLowerCase() === code.toLowerCase();
        const applied = updated.discount_codes?.some(entry => entry.applicable && sameCode(entry.code))
          || updated.cart_level_discount_applications?.some(offer => sameCode(offer.title))
          || updated.items.some(item => item.line_level_discount_allocations?.some(
            allocation => sameCode(allocation.discount_application.title)
          ));
        message.textContent = applied ? `${code} applied.` : `${code} is not currently reflected in your cart total. Check eligibility at checkout.`;
        if (applied) discount.reset();
      });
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
      if (writing || reading || retryNeeded) return;
      if (button === checkout) location.assign(checkout.dataset.url);
      if (button.hasAttribute('data-oc-add')) mutate('/add', { id: Number(button.dataset.ocAdd), quantity: 1 });
      if (button.hasAttribute('data-oc-offer')) applyDiscount(button.dataset.ocOffer);
      const action = button.dataset.ocQuantity;
      if (action) {
        const item = cart.items[Number(button.closest('[data-line]').dataset.line)];
        const { min = 1, increment = 1 } = item.quantity_rule || {};
        let quantity = 0;
        if (action === 'increase') quantity = item.quantity + increment;
        if (action === 'decrease' && item.quantity > min) quantity = Math.max(min, item.quantity - increment);
        mutate('/change', { id: item.key, quantity });
      }
    }, options);

    discount?.addEventListener('submit', event => {
      event.preventDefault();
      applyDiscount(discount.elements.discount.value);
    }, options);

    drawer.addEventListener('oudcart:open', refresh, options);
    document.addEventListener('cart:change', receive, options);
    document.addEventListener('cart:updated', receive, options);
    document.addEventListener('cart:refresh', receive, options);
    document.addEventListener('variant:add', event => {
      const action = event.detail?.actionAfterATC || window.themeHDN?.settings?.actionAfterATC;
      if (action === 'open_cart_drawer') window.OudCart.open();
    }, options);
    document.addEventListener('oud:cart:added', event => {
      if (event.detail?.open) window.OudCart.open();
    }, options);
    document.addEventListener('shopify:section:unload', event => {
      if (!event.target.contains(drawer)) return;
      if (drawer.open) drawer.close();
      reading?.abort();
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
