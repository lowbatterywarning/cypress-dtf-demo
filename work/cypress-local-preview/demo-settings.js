(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const editor = document.querySelector('cypress-artwork-editor');
    const openButton = document.querySelector('[data-demo-settings-open]');
    if (!openButton || !editor?.config?.methods) return;
    const labels = {
      front: 'Front', back: 'Back', pocket: 'Pocket / left chest',
      'left-sleeve': 'Left sleeve', 'right-sleeve': 'Right sleeve',
      'left-cuff': 'Left cuff', 'right-cuff': 'Right cuff',
      'left-chest': 'Left chest preset', 'short-sleeve': 'Short sleeve', 'long-sleeve': 'Long sleeve'
    };
    const names = { dtf: 'DTF', puff: 'Puff', glitter: 'Glitter', embroidery: 'Embroidery', sublimation: 'Sublimation' };
    const defaults = structuredClone(editor.config.methods);
    const defaultTiers = structuredClone(editor.config.bulkDiscounts || []);
    const storageKey = 'cypress-demo-settings-' + editor.config.model;
    const initial = () => ({ methods: structuredClone(defaults), enabled: Object.keys(defaults), bulkDiscounts: structuredClone(defaultTiers) });
    let saved = initial();
    let draft;
    let editing;
    const dialog = document.createElement('dialog');
    dialog.className = 'preview-settings-dialog';
    dialog.dataset.demoSettingsDialog = '';
    dialog.setAttribute('aria-labelledby', 'demo-settings-title');
    dialog.innerHTML = `
      <form>
        <header><h2 id="demo-settings-title">Demo settings</h2>
          <button type="button" class="btn btn--secondary" data-settings-close>Close</button></header>
        <div class="preview-settings-content">
          <p>Changes apply to this garment in your current browser tab. The shop's shared defaults stay in the settings file.</p>
          <fieldset><legend>Available methods</legend><div data-settings-enabled></div></fieldset>
          <fieldset><legend>Bulk discounts</legend><p>Sample tiers for this browser tab. Enter a starting quantity and discount percentage for each tier.</p>
            <div data-settings-tiers></div></fieldset>
          <label>Configure method<select data-settings-method></select></label>
          <fieldset><legend>Prices</legend><p>Enter amounts in dollars. Leave an unconfirmed price empty.</p>
            <div class="preview-settings-grid" data-settings-rates></div></fieldset>
          <fieldset><legend>Recommended sizes</legend><p>Width × height in inches</p>
            <div data-settings-sizes></div></fieldset>
          <p data-settings-error role="alert"></p>
        </div>
        <footer><button type="button" class="btn btn--secondary" data-demo-settings-reset>Restore defaults</button>
          <button type="button" class="btn btn--secondary" data-settings-close>Cancel</button>
          <button type="submit" class="btn" data-demo-settings-save>Apply settings</button></footer>
      </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    const select = dialog.querySelector('[data-settings-method]');
    const error = dialog.querySelector('[data-settings-error]');

    function install(settings) {
      if (!Array.isArray(settings?.enabled) || !settings.enabled.length ||
          settings.enabled.some((id) => !defaults[id] || !settings.methods?.[id])) return false;
      const previous = editor.method;
      if (editor.inline) {
        editor.clearInlineSession();
      }
      for (const state of Object.values(editor.state)) {
        if (state.applied) {
          state.review = structuredClone(state.applied.layout);
          state.reviewReason = 'Demo settings changed.';
          state.applied = null;
        }
      }
      editor.config.methods = Object.fromEntries(settings.enabled.map((id) => [id, structuredClone(settings.methods[id])]));
      editor.config.bulkDiscounts = structuredClone(settings.bulkDiscounts || defaultTiers);
      editor.methodSelect.replaceChildren(...settings.enabled.map((id) => new Option(names[id], id)));
      editor.methodSelect.value = settings.enabled.includes(previous) ? previous : settings.enabled[0];
      editor.refresh();
      editor.methodSelect.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    function renderTiers() {
      const container = dialog.querySelector('[data-settings-tiers]');
      container.replaceChildren(...(draft.bulkDiscounts || defaultTiers).map((tier, index) => {
        const row = document.createElement('div');
        row.className = 'preview-settings-grid';
        row.append(numericField('Starting quantity', tier.min, 'demoTierMin', String(index)),
          numericField('Discount %', tier.percent, 'demoTierPercent', String(index)));
        const inputs = row.querySelectorAll('input');
        inputs[0].step = '1'; inputs[0].min = '1'; inputs[0].required = true;
        inputs[1].max = '100'; inputs[1].required = true;
        return row;
      }));
    }

    function collectTiers() {
      const tiers = [...dialog.querySelectorAll('[data-demo-tier-min]')].map(input => ({
        min: input.valueAsNumber,
        percent: dialog.querySelector('[data-demo-tier-percent="' + input.dataset.demoTierMin + '"]').valueAsNumber
      }));
      if (tiers.some((tier, index) => !Number.isSafeInteger(tier.min) || tier.min < 1 ||
          !Number.isFinite(tier.percent) || tier.percent < 0 || tier.percent > 100 ||
          (index && tier.min <= tiers[index - 1].min)) || (tiers.length && (tiers[0].min !== 1 || tiers[0].percent !== 0))) {
        error.textContent = 'Start with quantity 1 at 0%, use increasing whole quantities, and percentages from 0 to 100.';
        return false;
      }
      draft.bulkDiscounts = tiers;
      return true;
    }

    function numericField(label, value, dataKey, key) {
      const wrapper = document.createElement('label');
      wrapper.append(document.createTextNode(label));
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.step = '.01';
      input.inputMode = 'decimal';
      input.value = value ?? '';
      input.dataset[dataKey] = key;
      wrapper.append(input);
      return wrapper;
    }

    function renderMethod() {
      editing = select.value;
      const method = draft.methods[editing];
      const rates = method.rates ?? {};
      const container = dialog.querySelector('[data-settings-rates]');
      container.replaceChildren(
        numericField('Shirt base price', rates.garmentCents == null ? '' : rates.garmentCents / 100, 'demoRate', 'garmentCents'),
        numericField('Shirt with front print', rates.frontWithGarmentCents == null ? '' : rates.frontWithGarmentCents / 100,
          'demoRate', 'frontWithGarmentCents')
      );
      for (const side of Object.keys(editor.config.fields)) {
        const value = rates.placements?.[side];
        container.append(numericField(labels[side], value == null ? '' : value / 100, 'demoPlacementRate', side));
      }
      const sizes = dialog.querySelector('[data-settings-sizes]');
      sizes.replaceChildren();
      for (const [key, pair] of Object.entries(method.designSizes ?? {})) {
        if (key.includes('cuff') && editor.config.sleeveStyle !== 'long' ||
            key === 'short-sleeve' && editor.config.sleeveStyle !== 'short' ||
            key === 'long-sleeve' && editor.config.sleeveStyle !== 'long') continue;
        const row = document.createElement('div');
        row.className = 'preview-settings-size';
        const title = document.createElement('strong');
        title.textContent = labels[key] || key;
        row.append(title, numericField('Width', pair[0], 'demoSizeWidth', key),
          numericField('Height', pair[1], 'demoSizeHeight', key));
        sizes.append(row);
      }
    }

    function collectMethod() {
      if (!form.reportValidity()) return false;
      const method = draft.methods[editing];
      method.rates = { placements: {} };
      for (const input of dialog.querySelectorAll('[data-demo-rate], [data-demo-placement-rate]')) {
        if (input.value === '') continue;
        const cents = Math.round(input.valueAsNumber * 100);
        if (!Number.isSafeInteger(cents) || cents < 0) return false;
        if (input.dataset.demoRate) method.rates[input.dataset.demoRate] = cents;
        else method.rates.placements[input.dataset.demoPlacementRate] = cents;
      }
      for (const input of dialog.querySelectorAll('[data-demo-size-width]')) {
        const key = input.dataset.demoSizeWidth;
        const height = dialog.querySelector('[data-demo-size-height="' + key + '"]');
        if (!input.value || !height.value || input.valueAsNumber <= 0 || height.valueAsNumber <= 0) {
          error.textContent = 'Enter a positive width and height for each recommendation.';
          return false;
        }
        method.designSizes[key] = [input.valueAsNumber, height.valueAsNumber];
      }
      return true;
    }

    openButton.addEventListener('click', () => {
      draft = structuredClone(saved);
      const enabled = dialog.querySelector('[data-settings-enabled]');
      enabled.replaceChildren(...Object.keys(defaults).map((id) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.dataset.demoMethodEnabled = id;
        input.checked = draft.enabled.includes(id);
        label.append(input, document.createTextNode(names[id]));
        return label;
      }));
      select.replaceChildren(...Object.keys(defaults).map((id) => new Option(names[id], id)));
      select.value = editor.method;
      error.textContent = '';
      renderMethod();
      renderTiers();
      dialog.showModal();
    });
    select.addEventListener('change', () => {
      if (!collectMethod()) {
        select.value = editing;
        return;
      }
      error.textContent = '';
      renderMethod();
    });
    dialog.addEventListener('click', (event) => {
      if (event.target.closest('[data-settings-close]')) dialog.close();
      if (event.target.closest('[data-demo-settings-reset]')) {
        saved = initial();
        install(saved);
        try { sessionStorage.removeItem(storageKey); } catch {}
        dialog.close();
      }
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!collectMethod() || !collectTiers()) return;
      draft.enabled = [...dialog.querySelectorAll('[data-demo-method-enabled]:checked')].map((input) => input.dataset.demoMethodEnabled);
      if (!draft.enabled.length) {
        error.textContent = 'Keep at least one printing method available.';
        return;
      }
      saved = structuredClone(draft);
      install(saved);
      try { sessionStorage.setItem(storageKey, JSON.stringify(saved)); } catch {}
      dialog.close();
    });
    try {
      const stored = JSON.parse(sessionStorage.getItem(storageKey));
      if (stored && install(stored)) saved = stored;
    } catch {}
  }, { once: true });
})();
