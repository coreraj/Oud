(() => {
  const root = document.querySelector('[data-oud-sticky], [data-oud-navigation]');
  if (!root || root.dataset.initialized) return;
  root.dataset.initialized = 'true';

  const mobile = matchMedia('(max-width: 767px)');
  const mode = root.dataset.stickyMode;
  const nav = root.querySelector('.oud-mobile-nav');
  const main = document.querySelector('main');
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
  let purchaseForm;
  let purchaseButton;
  let variantEvent;
  let trialOptions;
  let trialLookupSection;
  let configurationMessage = '';
  const purchaseSelector = 'form[data-product-form], form.hdt-main-product-form, form[action*="/cart/add"]';
  const triggerSelector = '[data-oud-trial], ' + purchaseSelector;
  const purchaseButtonSelector = '[data-add], button[name="add"], button[type="submit"]';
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
    switchButton.setAttribute('aria-label', slide === 0 ? 'Show Add to Cart' : 'Show navigation');
    status.textContent = slide === 1 ? configurationMessage : '';
  }

  function update() {
    frame = 0;
    const overlayOpen = [...document.querySelectorAll(overlaySelector)].some(element =>
      element.getClientRects().length && getComputedStyle(element).visibility === 'visible'
    );
    const threshold = root.dataset.threshold ?? root.dataset.oudNavThreshold ?? 0;
    const revealed = scrollY >= Number(threshold);
    if (!mode) {
      root.toggleAttribute('data-nav-visible', mobile.matches && revealed && !overlayOpen);
      root.toggleAttribute('data-nav-covered', overlayOpen);
      nav.inert = !mobile.matches || !revealed || overlayOpen;
      return;
    }

    if (mode === 'product') renderVariant();
    if (mode === 'home' && mobile.matches && revealed && !variants.options.length) findTrialByTitle(trialSection);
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

  const shopRoot = () => window.Shopify?.routes?.root || '/';
  const formatPrice = cents => new Intl.NumberFormat(document.documentElement.lang || undefined, {
    style: 'currency', currency: root.dataset.currency, minimumFractionDigits: 0
  }).format(cents / 100);

  function selectedPurchase() {
    if (mode !== 'product' || !purchaseForm) {
      const option = variants.selectedOptions[0];
      return { variant: option?.dataset, id: option?.value, quantity: Number(option?.dataset.quantity) || 1 };
    }

    const id = purchaseForm.elements.namedItem('id')?.value;
    const option = [...variants.options].find(entry => entry.value === id);
    const input = purchaseForm.elements.namedItem('quantity') || purchaseForm.querySelector('[data-quantity]');
    let variant = option?.dataset;
    if (!variant && id && String(variantEvent?.id) === id) {
      variant = {
        price: formatPrice(variantEvent.price),
        available: String(variantEvent.available),
        image: variantEvent.featured_image?.src
      };
    }
    return {
      id,
      variant,
      quantity: Math.max(Number(variant?.quantity) || 1, parseInt(input?.value, 10) || 1),
      blocked: purchaseButton?.disabled || purchaseButton?.getAttribute('aria-disabled') === 'true'
    };
  }

  function renderVariant() {
    const { variant, blocked } = selectedPurchase();
    const available = variant?.available === 'true';
    const amount = variant?.price || '';
    if (price.textContent !== amount) price.textContent = amount;
    const text = adding ? 'Adding…'
      : !variant ? (purchaseForm ? 'Choose options' : 'Currently unavailable')
      : !available ? 'Sold out' : blocked ? 'Unavailable' : button.dataset.label;
    if (label.textContent !== text) label.textContent = text;
    const disabled = adding || !available || Boolean(blocked);
    if (button.disabled !== disabled) button.disabled = disabled;
    if (variant?.image && button.dataset.oudFlyImage !== variant.image) button.dataset.oudFlyImage = variant.image;
    else if (!variant?.image) delete button.dataset.oudFlyImage;
  }

  function syncTrialVariant() {
    const selected = trialSection?.querySelector('[data-variant-input]')?.value;
    if ([...variants.options].some(option => option.value === selected)) variants.value = selected;
    renderVariant();
  }

  async function findTrialByTitle(section) {
    const title = section?.dataset.stickyTrialTitle?.trim().toLowerCase();
    if (!title || trialLookupSection === section) return;
    trialLookupSection = section;
    const query = new URLSearchParams({
      q: title,
      'resources[type]': 'product',
      'resources[options][unavailable_products]': 'show'
    });

    try {
      const suggestions = await fetch(shopRoot() + 'search/suggest.json?' + query);
      if (!suggestions.ok) return;
      const data = await suggestions.json();
      const matches = data.resources?.results?.products?.filter(item => item.title.trim().toLowerCase() === title);
      if (matches?.length !== 1 || !matches[0].handle) return;
      const response = await fetch(shopRoot() + 'products/' + encodeURIComponent(matches[0].handle) + '.js');
      if (!response.ok) return;
      const product = await response.json();
      if (section !== trialSection || variants.options.length || product.title?.trim().toLowerCase() !== title || !product.variants?.length) return;
      const options = product.variants.map(entry => {
        const option = new Option(entry.title, String(entry.id));
        option.dataset.price = formatPrice(entry.price);
        option.dataset.available = String(entry.available);
        option.dataset.quantity = String(entry.quantity_rule?.min || 1);
        option.dataset.image = entry.featured_image?.src || product.featured_image || '';
        return option;
      });
      variants.replaceChildren(...options);
      variants.value = options.find(option => option.dataset.available === 'true')?.value || options[0].value;
      variants.hidden = options.length < 2;
      configurationMessage = '';
      if (slide === 1) status.textContent = '';
      syncTrialVariant();
    } catch {
      // Keep the unavailable state when the storefront cannot resolve a unique product.
    }
  }

  const resize = new ResizeObserver(schedule);

  function findPurchaseForm() {
    const forms = [...(main?.querySelectorAll(purchaseSelector) || [])];
    const purchase = forms.map(form => ({
      form,
      button: form.querySelector(purchaseButtonSelector)
    })).filter(({ form, button }) => button?.getClientRects().length && !form.closest(
      '.hdt-sticky-btn-atc, hdt-sticky-btn-atc, dialog, .hdt-quick-add-modal, .hdt-quick-view-modal'
    ));
    const matchesProduct = ({ form }) => [...variants.options].some(
      option => option.value === form.elements.namedItem('id')?.value
    );
    return purchase.find(entry => entry.form.matches('[data-product-form], .hdt-main-product-form') && matchesProduct(entry))
      || purchase.find(entry => entry.form.matches('.hdt-main-product-form'))
      || purchase.find(matchesProduct);
  }

  function connectTrigger() {
    if (!mode) return;
    if (trigger) resize.unobserve(trigger);
    if (mode === 'product') {
      const purchase = findPurchaseForm();
      if (purchaseForm !== purchase?.form) variantEvent = undefined;
      purchaseForm = purchase?.form;
      purchaseButton = purchase?.button;
      trigger = purchaseButton;
      variants.hidden = Boolean(purchaseForm) || variants.options.length < 2;
      renderVariant();
    } else {
      const previousTrial = trialSection;
      const id = root.dataset.trigger.replace(/^#/, '');
      trialSection = main?.querySelector('[data-oud-trial]');
      const configuredTrigger = id && (document.getElementById(id) || document.getElementById('shopify-section-' + id)
        || [...(main?.querySelectorAll('.shopify-section[id]') || [])].find(section => section.id.endsWith('__' + id)));
      trigger = configuredTrigger || trialSection?.closest('.shopify-section') || trialSection;
      if (configuredTrigger) {
        trialSection = trigger.closest('[data-oud-trial]') || trigger.querySelector('[data-oud-trial]');
      }
      if (root.dataset.productConfigured !== 'true') {
        const source = trialSection?.querySelector('[data-sticky-product-source]');
        if (previousTrial !== trialSection || source !== trialOptions) {
          variants.replaceChildren(...(source ? [source.content.cloneNode(true)] : []));
          variants.hidden = !source?.hasAttribute('data-multiple');
          trialOptions = source;
        }
      }
      configurationMessage = '';
      if (root.hasAttribute('data-design-mode')) {
        if (!variants.options.length) {
          configurationMessage = 'Choose the Trial Kit product in Sticky Bottom Carousel or in the homepage Trial Kit section.';
        } else if (id && !configuredTrigger) {
          configurationMessage = 'The configured Trial Kit section was not found. Check its section ID.';
        } else if (!trigger) {
          configurationMessage = 'Add a Trial Kit section to the homepage or set its section ID.';
        }
      }
      if (slide === 1) status.textContent = configurationMessage;
      syncTrialVariant();
    }
    if (trigger) resize.observe(trigger);
    schedule();
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('pageshow', schedule);
  mobile.addEventListener('change', () => {
    if (mode === 'product') connectTrigger();
    schedule();
  });
  document.addEventListener('shopify:section:load', connectTrigger);
  document.addEventListener('shopify:section:unload', () => requestAnimationFrame(connectTrigger));
  document.addEventListener('shopify:section:reorder', connectTrigger);
  new MutationObserver(records => {
    const relevantNodes = (record, selector) => [...record.addedNodes, ...record.removedNodes].some(
      node => node.matches?.(selector) || node.querySelector?.(selector)
    );
    if (mode && records.some(record => record.type === 'childList' &&
      main?.contains(record.target) && (relevantNodes(record, triggerSelector)
        || (purchaseForm?.contains(record.target) && relevantNodes(record, purchaseButtonSelector))))) {
      connectTrigger();
    }
    if (records.some(record => {
      if (record.type === 'childList') return relevantNodes(record, overlaySelector);
      return record.target.matches('dialog, .hdt-drawer, [data-oth-drawer], [role="dialog"], [aria-modal]')
        || record.attributeName === 'aria-modal'
        || (mode === 'product' && purchaseForm?.contains(record.target));
    })) schedule();
  }).observe(document.body, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ['open', 'aria-hidden', 'aria-modal', 'hidden', 'class', 'style', 'disabled', 'aria-disabled', 'value', 'min']
  });

  if (button) {
    pages.forEach(page => page.addEventListener('click', () => select(Number(page.dataset.stickyPage))));
    switchButton.addEventListener('click', () => select(1 - slide));
    document.addEventListener('click', event => {
      if (mode === 'product' && purchaseForm?.parentElement?.contains(event.target)) schedule();
      if (mode === 'home' && trialSection?.contains(event.target) && event.target.closest('[data-variant]')) syncTrialVariant();
    });
    for (const eventName of ['input', 'change', 'variant:change']) {
      document.addEventListener(eventName, event => {
        if (mode !== 'product' || !purchaseForm) return;
        if (event.target === purchaseForm || purchaseForm.contains(event.target) || event.target.form === purchaseForm) {
          if (eventName === 'variant:change') variantEvent = event.detail?.variant;
          schedule();
        }
      }, true);
    }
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
      const { id, variant, quantity, blocked } = selectedPurchase();
      if (adding || root.inert || slide !== 1 || blocked || variant?.available !== 'true') return;
      if (purchaseForm && !purchaseForm.checkValidity()) {
        status.textContent = 'Complete the product options before adding to cart.';
        return;
      }
      const formData = purchaseForm && new FormData(purchaseForm);
      if (formData) {
        formData.set('id', id);
        formData.set('quantity', String(quantity));
      }
      const animation = window.OudFlyCart;
      const flight = animation?.start(button);
      adding = true;
      status.textContent = '';
      renderVariant();

      let item;
      try {
        const response = await fetch(shopRoot() + 'cart/add.js', {
          method: 'POST',
          headers: formData ? { Accept: 'application/json' } : { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: formData || JSON.stringify({ id, quantity })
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
          detail: { source: mode === 'product' ? 'oud-sticky-product' : 'oud-sticky-trial', item, open: true }
        }));
      }
    });
  }

  if (mode) {
    root.hidden = false;
    root.parentElement.setAttribute('data-ready', '');
    connectTrigger();
    resize.observe(root);
  }
  update();
})();
