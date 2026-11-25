// Demo presentation only. Shopify integration must be tested on an unpublished theme.
(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const editor = document.querySelector('cypress-artwork-editor');
    if (!editor?.inline) return;
    editor.relocating = true;
    document.body.classList.add('merchant-builder');
    const main = document.querySelector('main.fixture');
    const product = main.querySelector('.preview-product');
    const gallery = main.querySelector('.preview-gallery');
    const form = editor.form;
    const controls = editor.querySelector('.cypress-artwork__controls');
    const preview = editor.querySelector('.cypress-artwork__preview');
    const make = (tag, className, html) => {
      const node = document.createElement(tag);
      node.className = className;
      if (html) node.innerHTML = html;
      return node;
    };
    const left = make('section', 'builder-visual');
    const right = make('section', 'builder-details');
    const title = product.querySelector('h1');
    title.textContent = editor.config.model === 'C1717' ? 'Comfort Colors C1717' : 'Comfort Colors 6014';
    const subtitle = make('p', 'builder-subtitle', editor.config.model === 'C1717' ? 'Adult Heavyweight T-Shirt' : 'Adult Heavyweight Long Sleeve');
    title.after(subtitle);
    subtitle.after(make('div', 'builder-features', '<span>Garment-dyed cotton</span><span>Unisex fit</span><span>Heavyweight</span>'));
    const hint = product.querySelector('.preview-settings-hint');
    hint.querySelector('p').textContent = 'Sample settings · Simulated checkout';
    // Preserve the form, custom elements and upload mounts used by the existing editor.
    const metadata = [...product.children].filter(node => node !== form && !node.classList.contains('preview-cart'));
    right.append(...metadata);
    const uploadSections = Object.values(editor.state).map(state => state.placement);
    const artwork = make('section', 'builder-artwork');
    artwork.id = 'artwork';
    const artworkTitle = make('h2', 'builder-section-title');
    artworkTitle.dataset.builderArtworkTitle = '';
    artwork.append(artworkTitle, ...uploadSections);
    right.append(artwork);
    const sharing = make('label', 'builder-sharing', '<input type="checkbox" data-builder-all checked> Apply to All Sizes');
    const sharingNote = make('p', 'builder-help', 'Use one design for every selected size. Uncheck to edit each preview size separately.');
    right.append(sharing, sharingNote, controls);
    const fineTune = make('details', 'builder-fine-tune', '<summary>Fine-tune placement &amp; add text</summary>');
    fineTune.append(...[...controls.querySelectorAll('fieldset')].filter(field => !field.hasAttribute('data-artwork-design-size')));
    controls.append(fineTune);
    controls.append(editor.querySelector('[data-artwork-message]'));
    const sizeButtons = make('div', 'builder-size-buttons');
    for (const [index, label] of ['Small', 'Medium', 'Large', 'Extra Large'].entries()) {
      const button = make('button', 'btn btn--secondary');
      button.type = 'button';
      button.dataset.builderSize = index;
      button.textContent = label;
      sizeButtons.append(button);
    }
    const designSize = controls.querySelector('[data-artwork-design-size]');
    designSize.querySelector('legend').textContent = 'Print size';
    designSize.insertBefore(sizeButtons, designSize.querySelector('[data-artwork-recommendations]'));
    const positions = designSize.querySelector('[data-artwork-recommendations]');
    positions.querySelector('p').textContent = 'Print position';
    // Position presets stay below the preview; size controls remain beside the upload.
    const positionBox = make('div', 'builder-positions');
    positionBox.append(positions);
    const notes = form.querySelector('.preview-personalization');
    notes.firstChild.textContent = 'Additional instructions ';
    right.append(notes);
    const estimate = form.querySelector('[data-demo-estimate]');
    const order = make('div', 'builder-order');
    const bulk = make('section', 'builder-bulk', '<h2>Bulk Order Discounts</h2><div data-builder-tiers></div><p data-builder-next></p><small>Sample tiers · Final rates to be confirmed</small>');
    const summary = make('section', 'builder-summary', '<h2>Order Summary</h2><div><span data-builder-quantity>Subtotal</span><span data-builder-before>—</span></div><div class="builder-savings"><span data-builder-rate>Bulk discount (0%)</span><span data-builder-savings>—</span></div><div class="builder-total"><strong>Total</strong><strong data-builder-total>—</strong></div><p data-builder-each></p>');
    const cartButton = form.querySelector('[data-add-to-cart]');
    summary.append(cartButton);
    order.append(bulk, summary);
    right.append(order, estimate);
    const disclaimer = make('p', 'builder-disclaimer', 'Please note: The digital mockup is for visual reference only. Actual print size and placement may vary slightly depending on the garment size, style, and production process.');
    right.append(disclaimer);
    const cart = product.querySelector('.preview-cart');
    if (cart) right.append(cart);
    const views = make('div', 'builder-views');
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'Print area');
    const viewLabels = { front: 'Front', back: 'Back', 'left-sleeve': 'Left Sleeve', 'right-sleeve': 'Right Sleeve', pocket: 'Pocket', 'left-cuff': 'Left Cuff', 'right-cuff': 'Right Cuff' };
    for (const [side, label] of Object.entries(viewLabels)) {
      if (!editor.state[side]) continue;
      const button = make('button', 'btn btn--secondary');
      button.type = 'button';
      button.dataset.builderView = side;
      button.textContent = label;
      views.append(button);
    }
    const methods = make('section', 'builder-methods', '<h2>Print Method</h2><div data-builder-methods></div>');
    const descriptions = { dtf: 'Full color print', puff: 'Raised texture', glitter: 'Sparkle finish', embroidery: 'Stitched design', sublimation: 'Eligible products' };
    const renderMethods = () => {
      const group = methods.querySelector('[data-builder-methods]');
      const options = [...editor.methodSelect.options];
      if (group.dataset.signature !== options.map(option => option.value).join(',')) {
        group.replaceChildren(...options.map(option => {
          const button = make('button', 'btn btn--secondary');
          button.type = 'button';
          button.dataset.builderMethod = option.value;
          button.append(make('strong', '', option.text), make('small', '', descriptions[option.value] || ''));
          return button;
        }));
        group.dataset.signature = options.map(option => option.value).join(',');
      }
      for (const button of group.children) button.setAttribute('aria-pressed', String(button.dataset.builderMethod === editor.method));
    };
    const photo = gallery.querySelector('.preview-photo');
    const emptyImage = photo.querySelector('img');
    const emptyHelp = make('p', 'builder-empty-help', 'Upload artwork to see it on your shirt.');
    preview.append(emptyImage, emptyHelp);
    const toolbar = make('div', 'builder-toolbar', '<span>Drag to move · Use sliders to adjust</span><button type="button" class="btn btn--secondary" data-builder-reset>Reset placement</button>');
    const viewTitle = make('h2', 'builder-section-title', 'Print Area');
    left.append(preview, toolbar, viewTitle, views, positionBox, methods);
    right.querySelector('.preview-colors').classList.add('builder-colors');
    const moreColors = make('button', 'builder-more-colors', 'Show all colors');
    moreColors.type = 'button';
    moreColors.setAttribute('aria-expanded', 'false');
    right.querySelector('.preview-colors').append(moreColors);
    for (const label of right.querySelectorAll('.preview-swatch')) {
      const input = label.querySelector('input');
      input.setAttribute('aria-label', input.value === 'Midnighth' ? 'Midnight' : input.value);
      label.title = input.getAttribute('aria-label');
    }
    editor.querySelector('[data-artwork-method-control]').hidden = true;
    for (const close of editor.querySelectorAll('[data-artwork-close], [data-artwork-apply]')) close.hidden = true;
    main.append(form);
    form.replaceChildren(editor);
    editor.append(left, right);
    editor.relocating = false;
    product.remove();
    gallery.remove();
    editor.querySelector('.cypress-artwork__header').hidden = true;
    editor.querySelector('.cypress-artwork__footer').hidden = true;
    editor.activeSide ||= 'front';
    const money = cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: editor.config.currency || 'USD' }).format(cents / 100);
    window.cypressBulkQuote = (subtotal, quantity) => {
      const tiers = editor.config.bulkDiscounts || [];
      const percent = tiers.filter(tier => quantity >= tier.min).at(-1)?.percent || 0;
      if (subtotal == null) return { percent, savings: null, total: null };
      const savings = Math.round(subtotal * percent / 100);
      return { percent, savings, total: subtotal - savings };
    };
    function updateSummary() {
      const quantity = editor.grid.lines.reduce((sum, line) => sum + line.quantity, 0);
      const rates = editor.methodConfig?.rates;
      const sides = Object.keys(editor.state).filter(side => editor.hasOrderArtwork(side));
      const bundled = sides.includes('front') && Number.isSafeInteger(rates?.frontWithGarmentCents);
      const prices = [bundled ? rates.frontWithGarmentCents : rates?.garmentCents,
        ...sides.filter(side => side !== 'front' || !bundled).map(side => rates?.placements?.[side])];
      const known = sides.length && prices.every(price => Number.isSafeInteger(price) && price >= 0);
      const subtotal = known ? prices.reduce((sum, price) => sum + price, 0) * quantity : null;
      const quote = window.cypressBulkQuote(subtotal, quantity);
      summary.querySelector('[data-builder-quantity]').textContent = 'Subtotal · ' + quantity + ' PCS';
      summary.querySelector('[data-builder-before]').textContent = !sides.length ? 'Choose artwork to see total' : known ? money(subtotal) : 'Price to confirm';
      summary.querySelector('[data-builder-rate]').textContent = 'Bulk discount (' + quote.percent + '%)';
      summary.querySelector('[data-builder-savings]').textContent = quote.savings == null ? '—' : '−' + money(quote.savings);
      summary.querySelector('[data-builder-total]').textContent = quote.total == null ? '—' : money(quote.total);
      summary.querySelector('[data-builder-each]').textContent = known && quantity ? money(quote.total / quantity) + ' each · Before tax' : 'Demo estimate · Before tax';
      const tiers = editor.config.bulkDiscounts || [];
      bulk.querySelector('[data-builder-tiers]').replaceChildren(...tiers.map((tier, index) => {
        const end = tiers[index + 1]?.min;
        const row = make('div', 'builder-tier');
        if (quantity >= tier.min && (!end || quantity < end)) row.classList.add('is-current');
        row.append(make('span', '', tier.min + (end ? '–' + (end - 1) : '+') + ' PCS'), make('strong', '', tier.percent + '% OFF'));
        return row;
      }));
      const next = tiers.find(tier => tier.min > quantity && tier.percent > quote.percent);
      bulk.querySelector('[data-builder-next]').textContent = next ? 'Add ' + (next.min - quantity) + ' more to unlock ' + next.percent + '% OFF' : 'Your highest bulk discount is applied';
    }
    function update() {
      const side = editor.activeSide || 'front';
      const active = editor.session?.side === side && editor.session.color === editor.color && editor.session.method === editor.method && editor.session.url === editor.state[side]?.url;
      editor.canvas.hidden = !active;
      emptyImage.hidden = Boolean(active);
      emptyHelp.hidden = Boolean(active);
      emptyHelp.textContent = editor.state[side]?.failure || 'Upload artwork to see it on your shirt.';
      controls.hidden = !active;
      positionBox.hidden = !active;
      toolbar.querySelector('button').disabled = !active;
      if (active) {
        const position = editor.session.layout.position || (side === 'front' ? 'front' : side);
        for (const button of positionBox.querySelectorAll('[data-artwork-preset]')) {
          button.setAttribute('aria-pressed', String(button.dataset.artworkPreset === position));
        }
        const base = editor.recommendations(side).find(item => item.key === position) || editor.recommendations(side)[0];
        const width = editor.querySelector('[data-artwork-dimension=width]').valueAsNumber;
        const height = editor.querySelector('[data-artwork-dimension=height]').valueAsNumber;
        const scale = base ? Math.max(width / base.width, height / base.height) : 0;
        for (const button of sizeButtons.children) {
          button.setAttribute('aria-pressed', String(Math.abs(scale - [.5, .75, 1, 1.15][Number(button.dataset.builderSize)]) < .02));
        }
      }
      preview.querySelector('.cypress-artwork__size').hidden = !active;
      artworkTitle.textContent = 'Your Artwork · ' + viewLabels[side];
      for (const [key, state] of Object.entries(editor.state)) {
        state.placement.hidden = key !== side || !editor.supportsPlacement(key);
        state.action.hidden = true;
        const sample = state.placement.querySelector('[data-sample]');
        sample.textContent = state.previewOnly ? 'Use this sample' : 'Use sample';
        sample.setAttribute('aria-label', (state.previewOnly ? 'Use this sample' : 'Use sample') + ' artwork for the ' + viewLabels[key].toLowerCase());
      }
      for (const button of views.children) {
        button.hidden = !editor.supportsPlacement(button.dataset.builderView);
        button.setAttribute('aria-pressed', String(button.dataset.builderView === side));
      }
      const view = editor.config.colors?.[editor.color]?.[side] || editor.config.colors?.[editor.color]?.front;
      if (!active && view?.image) { emptyImage.src = view.image; emptyImage.alt = viewLabels[side] + ' garment preview'; }
      renderMethods();
      updateSummary();
    }
    editor.addEventListener('cypress:refresh', update);
    editor.addEventListener('cypress:preview', update);
    editor.scope.addEventListener('input', () => queueMicrotask(update));
    editor.scope.addEventListener('change', () => queueMicrotask(update));
    editor.scope.addEventListener('click', () => queueMicrotask(update));
    document.addEventListener('ajaxProduct:added', updateSummary);
    editor.addEventListener('click', async event => {
      const button = event.target.closest('button');
      if (!button || editor.saving || editor.committing) return;
      if (button.dataset.builderView) {
        editor.activateInlineSide(button.dataset.builderView);
        return;
      }
      if (editor.opening) return;
      if (button.dataset.builderMethod) {
        editor.methodSelect.value = button.dataset.builderMethod;
        editor.methodSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (button.hasAttribute('data-builder-size') && editor.session) {
        const base = editor.recommendations(editor.session.side).find(item => item.key === editor.session.layout.position) || editor.recommendations(editor.session.side)[0];
        if (base) {
          const scale = [.5, .75, 1, 1.15][Number(button.dataset.builderSize)];
          editor.resizeDesign(null, null, { width: base.width * scale, height: base.height * scale });
        }
      }
      if (button.hasAttribute('data-builder-reset') && editor.session) {
        const side = editor.session.side;
        editor.clearInlineSession(false);
        const state = editor.state[side];
        state.inlineLayout = null; state.applied = null; state.review = null; state.sizeLayouts = {};
        editor.activateInlineSide(side);
      }
      if (button === moreColors) {
        const expanded = right.querySelector('.builder-colors').classList.toggle('is-expanded');
        moreColors.textContent = expanded ? 'Show fewer colors' : 'Show all colors';
        moreColors.setAttribute('aria-expanded', String(expanded));
      }
    });
    sharing.querySelector('input').addEventListener('change', event => {
      editor.rememberInline();
      editor.applyAll = event.target.checked;
      for (const state of Object.values(editor.state)) state.sizeLayouts = {};
      if (editor.session) {
        editor.session.perSize = !editor.applyAll;
        editor.session.sizeLayouts = {};
        editor.edit();
      }
      sharingNote.textContent = editor.applyAll ? 'One design is applied to every selected size.' : 'Choose a preview size above the shirt to edit its design independently.';
    });
    update();
  }, { once: true });
})();
