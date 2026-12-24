(() => {
  const root = document.querySelector('[data-oud-sticky]');
  if (!root || root.dataset.initialized) return;
  root.dataset.initialized = 'true';

  const mode = root.dataset.stickyMode;
  if (!mode) return;

  const main = document.querySelector('main');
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
  let adding = false;

  const shopRoot = () => window.Shopify?.routes?.root || '/';
  const normalizeCurrency = value => String(value || '').replace(/Rs\.?\s*/g, '₹').replace(/[\s\u00a0\u202f]/g, '');
  const formatPrice = cents => normalizeCurrency(new Intl.NumberFormat(
    root.dataset.currency === 'INR' ? 'en-IN' : (document.documentElement.lang || undefined),
    { style: 'currency', currency: root.dataset.currency || 'INR', minimumFractionDigits: 0 }
  ).format(cents / 100));

  function update() {
    frame = 0;
    const overlayOpen = [...document.querySelectorAll(overlaySelector)].some(element =>
      element.getClientRects().length && getComputedStyle(element).visibility === 'visible'
    );

    if (mode === 'product') renderVariant();
    if (mode === 'home' && !variants.options.length) findTrialByTitle(trialSection);

    const bounds = trigger?.getBoundingClientRect();
    const stickyHeader = document.querySelector('header.oth-fixed');
    const headerBottom = stickyHeader ? Math.max(0, stickyHeader.getBoundingClientRect().bottom) : 0;
    const pastTrigger = Boolean(bounds && bounds.height > 0 && bounds.bottom <= headerBottom);
    const visible = pastTrigger && !overlayOpen;

    root.toggleAttribute('data-visible', visible);
    root.inert = !visible;
    status.textContent = visible ? configurationMessage : '';

    const clearance = Math.ceil(root.offsetHeight + parseFloat(getComputedStyle(root).bottom)) + 'px';
    const space = root.parentElement;
    if (space && space.style.getPropertyValue('--sticky-clearance') !== clearance) {
      space.style.setProperty('--sticky-clearance', clearance);
    }
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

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
    const amount = normalizeCurrency(variant?.price || '');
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
    if (trigger) resize.unobserve(trigger);
    if (mode === 'product') {
      const purchase = findPurchaseForm();
      if (purchaseForm !== purchase?.form) variantEvent = undefined;
      purchaseForm = purchase?.form;
      purchaseButton = purchase?.button;
      trialSection = main?.querySelector('[data-oud-trial]');
      trigger = purchaseButton || trialSection?.querySelector(purchaseButtonSelector) || trialSection;
      variants.hidden = Boolean(purchaseForm) || variants.options.length < 2;
      renderVariant();
    } else {
      const previousTrial = trialSection;
      const id = root.dataset.trigger.replace(/^#/, '');
      trialSection = main?.querySelector('[data-oud-trial]');
      const configuredTrigger = id && (document.getElementById(id) || document.getElementById('shopify-section-' + id)
        || [...(main?.querySelectorAll('.shopify-section[id]') || [])].find(section => section.id.endsWith('__' + id)));
      if (configuredTrigger) {
        trialSection = configuredTrigger.closest('[data-oud-trial]') || configuredTrigger.querySelector('[data-oud-trial]');
      }
      const trialAddButton = trialSection?.querySelector(purchaseButtonSelector);
      trigger = trialAddButton || configuredTrigger || trialSection?.closest('.shopify-section') || trialSection;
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
      syncTrialVariant();
    }
    if (trigger) resize.observe(trigger);
    schedule();
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('pageshow', schedule);
  document.addEventListener('shopify:section:load', connectTrigger);
  document.addEventListener('shopify:section:unload', () => requestAnimationFrame(connectTrigger));
  document.addEventListener('shopify:section:reorder', connectTrigger);
  new MutationObserver(records => {
    const relevantNodes = (record, selector) => [...record.addedNodes, ...record.removedNodes].some(
      node => node.matches?.(selector) || node.querySelector?.(selector)
    );
    if (records.some(record => record.type === 'childList' &&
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

    button.addEventListener('click', async () => {
      const { id, variant, quantity, blocked } = selectedPurchase();
      if (adding || root.inert || blocked || variant?.available !== 'true') return;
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

  root.hidden = false;
  root.parentElement.setAttribute('data-ready', '');
  connectTrigger();
  resize.observe(root);
  update();
})();
