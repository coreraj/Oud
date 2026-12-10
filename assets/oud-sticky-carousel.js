(() => {
  const root = document.querySelector('[data-oud-sticky]');
  if (!root || root.dataset.initialized) return;
  root.dataset.initialized = 'true';

  const mobile = matchMedia('(max-width: 767px)');
  const slides = [...root.querySelectorAll('[data-sticky-slide]')];
  const pages = [...root.querySelectorAll('[data-sticky-page]')];
  const switchButton = root.querySelector('[data-sticky-switch]');
  const viewport = root.querySelector('.oud-sticky__viewport');
  const button = root.querySelector('[data-sticky-add]');
  const variants = root.querySelector('[data-sticky-variant]');
  const label = root.querySelector('[data-sticky-label]');
  const price = root.querySelector('[data-sticky-price]');
  const status = root.querySelector('[data-sticky-status]');
  const overlaySelector = 'dialog[open], .hdt-drawer[open], [data-oth-drawer][aria-hidden="false"], [aria-modal="true"]:not([aria-hidden="true"]):not([hidden])';
  let trigger;
  let trialSection;
  let frame = 0;
  let slide = 0;
  let zone;
  let touch;
  let blockedClickUntil = 0;
  let adding = false;

  function select(next) {
    if (!slides[next] || next === slide) return;
    const hadFocus = slides[slide].contains(document.activeElement);
    slide = next;
    root.dataset.slide = String(slide);
    if (hadFocus) switchButton.focus({ preventScroll: true });
    slides.forEach((panel, index) => {
      panel.inert = index !== slide;
      panel.setAttribute('aria-hidden', String(index !== slide));
    });
    pages.forEach((page, index) => page.setAttribute('aria-pressed', String(index === slide)));
    switchButton.textContent = slide === 0 ? '›' : '‹';
    switchButton.setAttribute('aria-label', slide === 0 ? 'Show Trial Kit' : 'Show navigation');
    status.textContent = '';
  }

  function update() {
    frame = 0;
    const overlayOpen = [...document.querySelectorAll(overlaySelector)].some(element =>
      element.getClientRects().length && getComputedStyle(element).visibility === 'visible'
    );
    const revealed = scrollY >= Number(root.dataset.threshold);
    if (!overlayOpen) {
      const bounds = trigger?.getBoundingClientRect();
      const nextZone = !mobile.matches || !revealed ? 'hidden'
        : !bounds || bounds.height === 0 || bounds.top >= innerHeight ? 'before'
        : bounds.bottom <= 0 ? 'after' : 'within';
      if (zone !== nextZone) {
        zone = nextZone;
        select(zone === 'after' ? 1 : 0);
      }
    }

    const visible = mobile.matches && revealed && !overlayOpen;
    root.toggleAttribute('data-visible', visible);
    root.inert = !visible;
    if (mobile.matches) {
      const clearance = Math.ceil(root.offsetHeight + parseFloat(getComputedStyle(root).bottom)) + 'px';
      const space = root.parentElement;
      if (space.style.getPropertyValue('--sticky-clearance') !== clearance) {
        space.style.setProperty('--sticky-clearance', clearance);
      }
    }
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  function renderVariant() {
    const option = variants.selectedOptions[0];
    const available = option?.dataset.available === 'true';
    price.textContent = option?.dataset.price || '';
    label.textContent = adding ? 'Adding…' : available ? button.dataset.label : 'Sold out';
    button.disabled = adding || !available;
    if (option?.dataset.image) button.dataset.oudFlyImage = option.dataset.image;
    else delete button.dataset.oudFlyImage;
  }

  function syncTrialVariant() {
    const selected = trialSection?.querySelector('[data-variant-input]')?.value;
    if (variants && [...variants.options].some(option => option.value === selected)) {
      variants.value = selected;
      renderVariant();
    }
  }

  const resize = new ResizeObserver(schedule);

  function connectTrigger() {
    if (trigger) resize.unobserve(trigger);
    const id = root.dataset.trigger.replace(/^#/, '');
    trialSection = document.querySelector('main [data-oud-trial]');
    trigger = id
      ? document.getElementById(id) || document.getElementById('shopify-section-' + id) ||
        [...document.querySelectorAll('main .shopify-section[id]')].find(section => section.id.endsWith('__' + id))
      : trialSection?.closest('.shopify-section') || trialSection;
    if (id && trigger) trialSection = trigger.closest('[data-oud-trial]') || trigger.querySelector('[data-oud-trial]');
    if (trigger) resize.observe(trigger);
    syncTrialVariant();
    schedule();
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('pageshow', schedule);
  mobile.addEventListener('change', schedule);
  document.addEventListener('shopify:section:load', connectTrigger);
  document.addEventListener('shopify:section:unload', () => requestAnimationFrame(connectTrigger));
  document.addEventListener('shopify:section:reorder', connectTrigger);
  new MutationObserver(records => {
    if (records.some(({ target, type, attributeName, addedNodes, removedNodes }) => type === 'attributes'
      ? target.matches('dialog, .hdt-drawer, [data-oth-drawer], [role="dialog"], [aria-modal]') || attributeName === 'aria-modal'
      : [...addedNodes, ...removedNodes].some(node => node.matches?.(overlaySelector) || node.querySelector?.(overlaySelector)))) {
      schedule();
    }
  }).observe(document.body, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ['open', 'aria-hidden', 'aria-modal', 'hidden', 'class', 'style']
  });

  if (button) {
    pages.forEach(page => page.addEventListener('click', () => select(Number(page.dataset.stickyPage))));
    switchButton.addEventListener('click', () => select(1 - slide));
    document.addEventListener('click', event => {
      if (trialSection?.contains(event.target) && event.target.closest('[data-variant]')) syncTrialVariant();
    });
    variants.addEventListener('change', () => {
      status.textContent = '';
      renderVariant();
    });

    viewport.addEventListener('touchstart', event => {
      const point = event.touches[0];
      touch = event.touches.length === 1 && !event.target.closest('select')
        ? { x: point.clientX, y: point.clientY, id: point.identifier }
        : null;
    }, { passive: true });

    viewport.addEventListener('touchend', event => {
      const point = [...event.changedTouches].find(entry => entry.identifier === touch?.id);
      if (!point) return;
      const x = point.clientX - touch.x;
      const y = point.clientY - touch.y;
      touch = null;
      if (Math.abs(x) < 32 || Math.abs(x) < Math.abs(y) * 1.35) return;
      if (event.cancelable) event.preventDefault();
      blockedClickUntil = performance.now() + 350;
      const forward = getComputedStyle(root).direction === 'rtl' ? x > 0 : x < 0;
      select(forward ? 1 : 0);
    });

    viewport.addEventListener('touchcancel', () => { touch = null; }, { passive: true });
    viewport.addEventListener('click', event => {
      if (event.detail && performance.now() < blockedClickUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);

    button.addEventListener('click', async () => {
      const option = variants.selectedOptions[0];
      if (adding || root.inert || slide !== 1 || option?.dataset.available !== 'true') return;
      const animation = window.OudFlyCart;
      const flight = animation?.start(button);
      adding = true;
      status.textContent = '';
      renderVariant();

      let item;
      try {
        const response = await fetch((window.Shopify?.routes?.root || '/') + 'cart/add.js', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ id: option.value, quantity: Number(option.dataset.quantity) })
        });
        item = await response.json();
        if (!response.ok) throw new Error(item.description || item.message || 'Unable to add to cart.');
      } catch (error) {
        flight?.cancel();
        status.textContent = error instanceof TypeError ? 'Could not reach the cart. Please try again.' : error.message;
        adding = false;
        renderVariant();
        return;
      }

      try {
        if (flight) {
          await animation.complete(flight, item);
          await animation.waitForMotion();
        }
      } catch {
        flight?.cancel();
      } finally {
        adding = false;
        renderVariant();
        document.dispatchEvent(new CustomEvent('oud:cart:added', {
          detail: { source: 'oud-sticky-trial', item, open: true }
        }));
      }
    });
  }

  root.hidden = false;
  root.parentElement.setAttribute('data-ready', '');
  connectTrigger();
  resize.observe(root);
  update();
})();
