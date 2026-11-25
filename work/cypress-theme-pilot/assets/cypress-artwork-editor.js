(() => {
  if (customElements.get('cypress-artwork-editor')) return;

  const labels = {
    front: 'Front', back: 'Back', 'left-sleeve': 'Left sleeve', 'right-sleeve': 'Right sleeve',
    pocket: 'Pocket', 'left-cuff': 'Left cuff', 'right-cuff': 'Right cuff'
  };
  const sides = Object.keys(labels);
  const methodLabels = { dtf: 'DTF', puff: 'Puff', glitter: 'Glitter', embroidery: 'Embroidery', sublimation: 'Sublimation' };
  const presetLabels = {
    front: 'Full front', back: 'Back', 'left-chest': 'Left chest', 'right-chest': 'Right chest', 'short-sleeve': 'Sleeve', 'long-sleeve': 'Sleeve',
    pocket: 'Pocket', 'left-cuff': 'Cuff', 'right-cuff': 'Cuff'
  };
  const sleeveDimensions = { short: [4, 4], long: [3.15, 15.75] };
  const fonts = { Poppins: 400, Montserrat: 600, Whisper: 400 };
  const fontMeasureSize = 256;
  const generatedFields = new WeakMap();
  const uploadSelector = '[data-cypress-artwork-upload]';
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  const inches = (value) => value.toFixed(2);
  const fileKeys = (side) => ({
    proof: `_${labels[side]} garment proof`,
    print: `_${labels[side]} production PNG`
  });

  // The app may initialize its fields while the product page is still parsing.
  document.addEventListener('upload:ready', (event) => {
    const host = event.target.closest?.(uploadSelector);
    if (host && typeof event.detail?.uploadFile === 'function') generatedFields.set(host, event.detail);
  });

  function imageURL(value) {
    if (typeof value !== 'string' || !value) return null;
    try {
      const url = new URL(value, location.href);
      return url.protocol === 'https:' || url.origin === location.origin ? url : null;
    } catch {
      return null;
    }
  }

  async function loadImage(url) {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = url;
    await image.decode();
    return image;
  }

  async function loadOriginal(url, signal) {
    const response = await fetch(url, { signal, credentials: 'omit' });
    if (!response.ok) throw new Error('The original could not be loaded.');
    const file = await response.blob();
    const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!png && !jpeg) return null;
    const src = URL.createObjectURL(file);
    try {
      return await loadImage(src);
    } finally {
      URL.revokeObjectURL(src);
    }
  }

  function printPixels(widthIn, heightIn, dpi) {
    if (![widthIn, heightIn].every(Number.isFinite) || widthIn <= 0 || heightIn <= 0 ||
        !Number.isInteger(dpi) || dpi < 1 || dpi > 1200) return null;
    const pixels = [Math.round(widthIn * dpi), Math.round(heightIn * dpi)];
    return Math.min(...pixels) < 1 || Math.max(...pixels) > 8192 ||
      pixels[0] * pixels[1] > 16_777_216 ? null : pixels;
  }

  function printProfile(garment, side, mockup) {
    const url = imageURL(mockup?.image);
    const print = garment?.[side];
    if (!url || !print) return null;
    const { chestIn, lengthIn } = garment;
    const { chestFraction, lengthFraction, centerX, collarY } = mockup;
    const { widthIn, heightIn, dpi, leftIn, topIn } = print;
    if (![chestIn, lengthIn, chestFraction, lengthFraction, centerX, collarY, widthIn, heightIn, dpi, leftIn, topIn]
        .every(Number.isFinite)) return null;
    if (chestIn <= 0 || lengthIn <= 0 || chestFraction <= 0 || chestFraction > 1 ||
        lengthFraction <= 0 || lengthFraction > 1 || centerX <= 0 || centerX >= 1 || collarY < 0 || collarY >= 1) return null;
    const pixels = printPixels(widthIn, heightIn, dpi);
    if (!pixels || widthIn < 1 || heightIn < 1) return null;
    // Use the garment measurements to frame the photo.
    const imageWidth = chestIn / chestFraction;
    const imageHeight = lengthIn / lengthFraction;
    if (topIn < 0 || leftIn < -centerX * imageWidth || leftIn + widthIn > (1 - centerX) * imageWidth ||
        topIn + heightIn > (1 - collarY) * imageHeight) return null;
    return { ...print, url, pixels, imageWidth, imageHeight, centerX, collarY };
  }

  function sleeveProfile(mockup, dimensions, dpi, previewScale) {
    const url = imageURL(mockup?.image);
    if (!url || !dimensions) return null;
    const [widthIn, heightIn] = dimensions;
    const pixels = printPixels(widthIn, heightIn, dpi);
    const { centerX, hemY, printWidthFraction, hemOffsetIn } = mockup;
    if (!pixels || ![centerX, hemY, printWidthFraction, hemOffsetIn].every(Number.isFinite) ||
        printWidthFraction <= 0 || centerX - printWidthFraction / 2 < 0 ||
        centerX + printWidthFraction / 2 > 1 || hemY <= 0 || hemY > 1 || hemOffsetIn < 0) return null;
    return { url, pixels, widthIn, heightIn, dpi, centerX, hemY, printWidthFraction, hemOffsetIn, previewScale };
  }

  function visualProfile(garment, mockup, sleeve, previewScale) {
    const url = imageURL(mockup?.image);
    if (!url || !garment || !Array.isArray(mockup.fabric) || mockup.fabric.length < 3 ||
        !mockup.fabric.every((point) => Array.isArray(point) && point.length === 2 &&
          point.every((value) => Number.isFinite(value) && value >= 0 && value <= 1))) return null;
    const imageWidth = sleeve ? mockup.photoWidthIn * previewScale : garment.chestIn / mockup.chestFraction;
    if (!Number.isFinite(imageWidth) || imageWidth <= 0 || !Number.isFinite(previewScale) || previewScale <= 0) return null;
    return { url, visual: true, dpi: 300, imageWidth, previewScale, fabric: mockup.fabric };
  }

  function fitVisualProof(profile, mockup) {
    const widthIn = profile.imageWidth;
    const heightIn = widthIn * mockup.naturalHeight / mockup.naturalWidth;
    const scale = 1000 / Math.max(mockup.naturalWidth, mockup.naturalHeight);
    const width = Math.max(1, Math.round(mockup.naturalWidth * scale));
    const height = Math.max(1, Math.round(mockup.naturalHeight * scale));
    const pixelsPerInch = Math.min(width / widthIn, height / heightIn) * profile.previewScale;
    const photoWidth = widthIn * pixelsPerInch;
    const photoHeight = heightIn * pixelsPerInch;
    const photo = [(width - photoWidth) / 2, (height - photoHeight) / 2, photoWidth, photoHeight];
    const points = profile.fabric.map(([x, y]) => ({ x: x * widthIn, y: y * heightIn }));
    const edges = points.map(({ x, y }, i) => {
      const next = points[(i + 1) % points.length];
      const nx = y - next.y;
      const ny = next.x - x;
      return { nx, ny, offset: nx * x + ny * y };
    });
    // A clockwise convex outline lets us fit each rectangular layer against its edges.
    if (edges.some(({ nx, ny, offset }) => (!nx && !ny) ||
        points.some(({ x, y }) => nx * x + ny * y < offset - 1e-6))) return null;
    Object.assign(profile, { widthIn, heightIn, points, edges });
    return { width, height, photo, area: photo };
  }

  function fitProof(profile, mockup) {
    if (profile.visual) return fitVisualProof(profile, mockup);
    if (profile.hemY !== undefined) {
      const scale = 1000 / Math.max(mockup.naturalWidth, mockup.naturalHeight);
      const photoWidth = mockup.naturalWidth * scale;
      const photoHeight = mockup.naturalHeight * scale;
      const width = Math.ceil(photoWidth);
      const height = Math.ceil(photoHeight);
      const photoX = (width - photoWidth) / 2;
      const photoY = (height - photoHeight) / 2;
      const areaWidth = photoWidth * profile.printWidthFraction;
      const pixelsPerInch = areaWidth / profile.widthIn;
      const areaHeight = profile.heightIn * pixelsPerInch;
      const center = photoWidth * profile.centerX;
      const hem = photoHeight * profile.hemY;
      const x = center - areaWidth / 2;
      const y = hem - profile.hemOffsetIn * pixelsPerInch - areaHeight;
      if (y < 0) return null;
      // Anchor the scaled photo at the sleeve center and hem so the print coordinates stay fixed.
      const photoScale = Math.max(profile.previewScale, (hem - y) / hem,
        areaWidth / (2 * Math.min(center, photoWidth - center)));
      const photo = [
        photoX + center * (1 - photoScale),
        photoY + hem * (1 - photoScale),
        photoWidth * photoScale,
        photoHeight * photoScale
      ];
      return { width, height, photo, area: [photoX + x, photoY + y, areaWidth, areaHeight] };
    }

    const scale = 1000 / Math.max(profile.imageWidth, profile.imageHeight);
    const width = Math.max(1, Math.round(profile.imageWidth * scale));
    const height = Math.max(1, Math.round(profile.imageHeight * scale));
    const photoScale = Math.min(width / mockup.naturalWidth, height / mockup.naturalHeight);
    const photoWidth = mockup.naturalWidth * photoScale;
    const photoHeight = mockup.naturalHeight * photoScale;
    const photoX = (width - photoWidth) * profile.centerX;
    const photoY = (height - photoHeight) * profile.collarY;

    // Use the rendered chest width for both axes so an inch has the same scale in any direction.
    const pixelsPerInch = photoWidth / profile.imageWidth;
    const x = photoX + photoWidth * profile.centerX + profile.leftIn * pixelsPerInch;
    const y = photoY + photoHeight * profile.collarY + profile.topIn * pixelsPerInch;
    const areaWidth = profile.widthIn * pixelsPerInch;
    const areaHeight = profile.heightIn * pixelsPerInch;
    if (x < photoX - 1e-6 || x + areaWidth > photoX + photoWidth + 1e-6 ||
        y + areaHeight > photoY + photoHeight + 1e-6) return null;
    return { width, height, photo: [photoX, photoY, photoWidth, photoHeight], area: [x, y, areaWidth, areaHeight] };
  }

  function setFont(context, text) {
    context.font = `${fonts[text.font]} ${fontMeasureSize}px "${text.font}"`;
    context.textAlign = 'left';
    context.textBaseline = 'alphabetic';
    context.direction = 'ltr';
  }

  function textBounds(context, text) {
    if (!text.value.trim()) return { width: 0, height: 0, left: 0, ascent: 0 };
    setFont(context, text);
    const metrics = context.measureText(text.value.trim());
    const scale = text.size / fontMeasureSize;
    return {
      width: (metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight) * scale,
      height: (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent) * scale,
      left: metrics.actualBoundingBoxLeft,
      ascent: metrics.actualBoundingBoxAscent
    };
  }

  function designLayers(context, { layout: { art, text }, ratio }) {
    const layers = [{ ...art, height: art.width / ratio }];
    const bounds = textBounds(context, text);
    if (bounds.width > 0 && bounds.height > 0) layers.push({ x: text.x, y: text.y, ...bounds });
    return layers;
  }

  function designBounds(layers) {
    const x = Math.min(...layers.map((layer) => layer.x));
    const y = Math.min(...layers.map((layer) => layer.y));
    return {
      x, y,
      width: Math.max(...layers.map((layer) => layer.x + layer.width)) - x,
      height: Math.max(...layers.map((layer) => layer.y + layer.height)) - y
    };
  }

  function edgeClearance({ nx, ny, offset }, x, y, { width, height }) {
    return nx * x + ny * y + Math.min(0, nx * width) + Math.min(0, ny * height) - offset;
  }

  function fitsFabric(profile, rect) {
    return profile.edges.every((edge) => edgeClearance(edge, rect.x, rect.y, rect) >= -1e-6);
  }

  function fitPosition(profile, rect) {
    if (fitsFabric(profile, rect)) return rect;
    // Inset each edge by the layer extents to find valid positions for its upper-left corner.
    let positions = profile.points;
    for (const edge of profile.edges) {
      positions = positions.flatMap((start, i, polygon) => {
        const end = polygon[(i + 1) % polygon.length];
        const from = edgeClearance(edge, start.x, start.y, rect);
        const to = edgeClearance(edge, end.x, end.y, rect);
        const points = from >= 0 ? [start] : [];
        if ((from < 0) !== (to < 0)) {
          const t = from / (from - to);
          points.push({ x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) });
        }
        return points;
      });
    }
    let nearest = null;
    let distance = Infinity;
    for (const [i, start] of positions.entries()) {
      const end = positions[(i + 1) % positions.length];
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const t = dx || dy ? clamp(((rect.x - start.x) * dx + (rect.y - start.y) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
      const x = start.x + dx * t;
      const y = start.y + dy * t;
      const candidate = (rect.x - x) ** 2 + (rect.y - y) ** 2;
      if (candidate < distance) {
        nearest = { x, y };
        distance = candidate;
      }
    }
    return nearest;
  }

  function shiftLayout(layout, x, y) {
    for (const layer of [layout.art, layout.text]) {
      layer.x += x;
      layer.y += y;
    }
  }

  function layoutForProfile(context, session, profile) {
    const size = session.choices?.find((choice) => choice.profile === profile)?.size;
    const layout = session.perSize && session.sizeLayouts?.[size] || session.layout;
    if (!profile.visual ||
        (profile.widthIn === layout.space.widthIn && profile.heightIn === layout.space.heightIn)) return layout;
    // Carry the composition center into the same relative spot and keep every layer's inches.
    const bounds = designBounds(designLayers(context, { ...session, layout }));
    const next = structuredClone(layout);
    shiftLayout(next,
      (bounds.x + bounds.width / 2) * (profile.widthIn / layout.space.widthIn - 1),
      (bounds.y + bounds.height / 2) * (profile.heightIn / layout.space.heightIn - 1));
    next.space = { widthIn: profile.widthIn, heightIn: profile.heightIn };
    return next;
  }

  function drawLayers(context, { layout, original, ratio }) {
    const { art, text } = layout;
    context.drawImage(original, art.x, art.y, art.width, art.width / ratio);
    if (!text.value.trim()) return;
    const bounds = textBounds(context, text);
    context.save();
    context.translate(text.x, text.y);
    const scale = text.size / fontMeasureSize;
    context.scale(scale, scale);
    context.fillStyle = text.color;
    context.fillText(text.value.trim(), bounds.left, bounds.ascent);
    context.restore();
  }

  function drawDesign(context, session, x, y, width, height) {
    const { profile } = session;
    context.save();
    context.translate(x, y);
    context.scale(width / profile.widthIn, height / profile.heightIn);
    context.beginPath();
    if (profile.visual) {
      for (const point of profile.points) context.lineTo(point.x, point.y);
      context.closePath();
    } else {
      context.rect(0, 0, profile.widthIn, profile.heightIn);
    }
    context.clip();
    drawLayers(context, session);
    context.restore();
  }

  function drawProof(canvas, session, showGuide) {
    const { profile } = session;
    const { width, height, photo, area } = profile.proof;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d');
    const [x, y, areaWidth, areaHeight] = area;
    context.clearRect(0, 0, width, height);
    if (profile.visual || profile.previewScale < 1) {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(profile.mockup, ...photo);
    drawDesign(context, session, x, y, areaWidth, areaHeight);
    if (!showGuide || profile.visual) return;
    context.save();
    context.strokeStyle = '#fff';
    context.lineWidth = 4;
    context.strokeRect(x, y, areaWidth, areaHeight);
    context.strokeStyle = '#0a214b';
    context.lineWidth = 2;
    context.setLineDash([7, 5]);
    context.strokeRect(x, y, areaWidth, areaHeight);
    context.restore();
  }

  function pngBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not render the image.')), 'image/png');
    });
  }

  async function setPngDensity(blob, dpi) {
    // Canvas supplies its own density. Replace pHYs, or insert it after IHDR.
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const density = new Uint8Array(21);
    const header = new DataView(density.buffer);
    header.setUint32(0, 9);
    density.set([112, 72, 89, 115], 4); // pHYs
    const pixelsPerMeter = Math.round(dpi / .0254);
    header.setUint32(8, pixelsPerMeter);
    header.setUint32(12, pixelsPerMeter);
    density[16] = 1;
    let crc = 0xffffffff;
    for (const byte of density.subarray(4, 17)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    header.setUint32(17, crc ^ 0xffffffff);
    for (let offset = 33; offset + 12 <= bytes.length;) {
      const end = offset + view.getUint32(offset) + 12;
      const type = view.getUint32(offset + 4);
      if (type === 0x70485973) {
        return new Blob([bytes.subarray(0, offset), density, bytes.subarray(end)], { type: 'image/png' });
      }
      if (type === 0x49444154) break; // IDAT
      offset = end;
    }
    return new Blob([bytes.subarray(0, 33), density, bytes.subarray(33)], { type: 'image/png' });
  }

  async function renderFile(session, kind) {
    const canvas = document.createElement('canvas');
    try {
      if (kind === 'proof') {
        drawProof(canvas, session, false);
        return await pngBlob(canvas);
      }
      const { profile } = session;
      const context = canvas.getContext('2d');
      if (profile.visual) {
        const bounds = designBounds(designLayers(context, session));
        [canvas.width, canvas.height] = printPixels(bounds.width, bounds.height, profile.dpi);
        context.scale(canvas.width / bounds.width, canvas.height / bounds.height);
        context.translate(-bounds.x, -bounds.y);
        drawLayers(context, session);
      } else {
        [canvas.width, canvas.height] = profile.pixels;
        drawDesign(context, session, 0, 0, canvas.width, canvas.height);
      }
      return await setPngDensity(await pngBlob(canvas), session.profile.dpi);
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  function lineArtworkProperties(context, session, profile) {
    const { side, layout: { art, text }, ratio } = session;
    const label = labels[side];
    const properties = {};
    if (profile.visual) {
      const { width, height } = designBounds(designLayers(context, session));
      properties[`_${label} print size`] = `${inches(width)} × ${inches(height)} in` +
        (session.print ? ` at ${profile.dpi} DPI` : '');
    } else {
      const origin = profile.leftIn === 0 ? 'on centerline' :
        `${inches(Math.abs(profile.leftIn))} in ${profile.leftIn < 0 ? 'left' : 'right'} of centerline`;
      const placement = side.endsWith('-sleeve')
        ? `Centered on the wearer's ${label.toLowerCase()}. Bottom edge ${inches(profile.hemOffsetIn)} in above the sleeve hem.`
        : `Top left ${origin}, ${inches(profile.topIn)} in below collar.`;
      properties[`_${label} print area`] =
        `${inches(profile.widthIn)} × ${inches(profile.heightIn)} in at ${profile.dpi} DPI. ${placement}`;
      properties[`_${label} artwork placement`] =
        `${inches(art.width)} × ${inches(art.width / ratio)} in; ${inches(art.x)} in right, ${inches(art.y)} in down from print-area top left.`;
    }
    if (text.value.trim()) {
      properties[`_${label} text`] = text.value.trim();
      const styling = `${text.font}, ${inches(text.size)} in, ${text.color}`;
      properties[`_${label} text settings`] = profile.visual ? styling :
        `${styling}; ${inches(text.x)} in right, ${inches(text.y)} in down from print-area top left.`;
    }
    return properties;
  }

  class CypressArtworkEditor extends HTMLElement {
    connectedCallback() {
      if (this.relocating) return;
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.connectedCallback(), { once: true });
        return;
      }
      if (!this.isConnected || this.listeners) return;
      this.form = this.closest('form');
      this.scope = this.form?.closest('.product-single__meta');
      this.dialog = this.querySelector('dialog');
      if (!this.scope || !this.dialog?.showModal) return;
      try {
        this.config = JSON.parse(this.querySelector('[data-artwork-config]').textContent);
      } catch {
        return;
      }
      if (!Number.isInteger(this.config?.colorOption) || this.config.colorOption < 1 ||
          !this.config.sizes || Array.isArray(this.config.sizes)) return;
      this.visual = this.config.placementMode === 'visual';
      this.inline = this.visual && this.config.inline === true;
      this.applyAll = true;
      if (this.visual) {
        this.referenceArea = Math.max(0, ...Object.values(this.config.sizes)
          .map((garment) => garment?.chestIn * garment?.lengthIn).filter(Number.isFinite));
      }
      const style = this.config.sleeveStyle;
      this.sleeveSize = Object.hasOwn(sleeveDimensions, style) ? sleeveDimensions[style] : null;

      this.canvas = this.querySelector('canvas');
      this.context = this.canvas.getContext('2d');
      this.sizeSelect = this.querySelector('[data-artwork-size]');
      this.methodSelect = this.querySelector('[data-artwork-method]');
      this.cuffs = this.querySelector('[data-artwork-cuffs]');
      this.methodsConfigured = this.visual && Object.hasOwn(this.config, 'methods');
      const methods = this.methodsConfigured ? Object.keys(methodLabels).filter((id) =>
        ['png-300', 'proof'].includes(this.config.methods?.[id]?.output)) : [];
      this.methodSelect.replaceChildren(...methods.map((id) => new Option(methodLabels[id], id)));
      this.querySelector('[data-artwork-method-control]').hidden = methods.length === 0;
      if (methods.length) this.methodSelect.value = methods.includes('dtf') ? 'dtf' : methods[0];
      this.controls = Object.fromEntries([...this.querySelectorAll('[data-artwork-control]')]
        .map((control) => [control.dataset.artworkControl, control]));
      this.querySelector('[data-artwork-design-size]').hidden = !this.visual;
      this.querySelector('[data-artwork-layer-width]').hidden = this.visual;
      if (this.visual) this.canvas.setAttribute('aria-label', 'Garment mockup with your design');
      this.state = Object.fromEntries([...this.querySelectorAll('[data-artwork-side]')].map((action) => {
        const side = action.dataset.artworkSide;
        const placement = action.closest('[data-artwork-placement]');
        if (side.endsWith('-cuff')) this.cuffs.append(placement);
        return [side, {
          action, placement, open: action.querySelector('[data-artwork-open]'),
          original: action.querySelector('[data-artwork-original]'),
          status: action.querySelector('[data-artwork-status]')
        }];
      }));
      this.listeners = new AbortController();
      const on = (target, type, callback) => target.addEventListener(type, callback, { signal: this.listeners.signal });
      for (const side of Object.keys(this.state)) {
        on(this.state[side].open, 'click', () => this.open(side));
        on(this.state[side].original, 'click', () => this.useOriginal(side));
      }
      on(document, 'upload:added', (event) => this.uploadChanged(event));
      on(document, 'upload:removed', (event) => this.uploadChanged(event));
      if (this.inline) on(this.form, 'ajaxProduct:added', () => this.refresh());
      on(this.methodSelect, 'change', () => this.refresh());
      on(this.scope, 'change', () => this.refresh());
      on(this.scope, 'input', (event) => {
        if (event.target.matches('[data-sqg-qty]')) this.refresh();
      });
      on(this.scope, 'click', (event) => {
        if (event.target.closest('[data-sqg-inc], [data-sqg-dec]')) this.refresh();
      });
      on(this.sizeSelect, 'change', () => {
        if (!this.session || this.saving) return;
        const preview = this.session.choices.find(({ size }) => size === this.sizeSelect.value);
        if (!preview) return;
        this.rememberSize();
        this.session.layout = structuredClone(layoutForProfile(this.context, this.session, preview.profile));
        this.session.preview = preview;
        this.pointer = null;
        this.updateControls();
      });
      const controlScope = this.inline ? this : this.dialog;
      on(controlScope, 'input', (event) => this.changeControl(event.target));
      on(controlScope, 'change', (event) => {
        const axis = event.target.dataset.artworkDimension;
        if (axis && this.session && !this.saving) this.resizeDesign(axis, event.target.valueAsNumber);
      });
      on(controlScope, 'click', (event) => this.dialogClick(event));
      on(controlScope, 'keydown', (event) => {
        if (event.key !== 'Enter' || !event.target.matches('input')) return;
        event.preventDefault();
        if (event.target.hasAttribute('data-artwork-dimension')) event.target.blur();
      });
      on(this.dialog, 'close', () => {
        if (this.inline) return;
        const button = this.state[this.session?.side]?.open;
        this.session = null;
        this.pointer = null;
        if (this.visual) {
          this.querySelectorAll('[data-artwork-dimension]').forEach((input) => { input.value = ''; });
        }
        this.refresh();
        if (!this.inline && button && !button.hidden) button.focus();
      });
      on(this.canvas, 'pointerdown', (event) => this.startDrag(event));
      on(this.canvas, 'pointermove', (event) => this.moveDrag(event));
      on(this.canvas, 'lostpointercapture', () => { this.pointer = null; });
      this.refresh();
    }

    disconnectedCallback() {
      if (this.relocating) return;
      this.listeners?.abort();
      this.listeners = null;
      for (const [side, state] of Object.entries(this.state || {})) {
        state.loading?.abort();
        if (this.methodsConfigured) this.originalWrapper(side)?.removeAttribute('data-artwork-incompatible');
        if (!this.contains(state.action)) state.placement.append(state.action);
      }
      this.session = null;
      this.pointer = null;
      if (this.dialog?.open) this.dialog.close();
    }

    get grid() {
      return [...this.scope.querySelectorAll('size-qty-grid')]
        .find((grid) => grid.form === this.form);
    }

    get color() {
      return this.grid?.selectedOptions()[this.config.colorOption - 1];
    }

    get method() {
      return this.methodSelect.value;
    }

    get methodConfig() {
      return this.config.methods?.[this.method];
    }

    supportsPlacement(side) {
      return Boolean(this.state[side]) && (!this.methodsConfigured || Boolean(this.method)) &&
        (this.methodConfig?.placements?.includes(side) ?? true);
    }

    hasOrderArtwork(side) {
      return this.supportsPlacement(side) && Boolean(this.state[side]?.url) && !this.state[side].previewOnly;
    }

    includePreviewSample(side) {
      const state = this.state[side];
      if (!this.inline || !state?.url || !state.previewOnly) return false;
      state.previewOnly = false;
      this.refresh();
      return true;
    }

    originalWrapper(side) {
      return this.form.querySelector(`#${CSS.escape(this.config.fields[side])}`);
    }

    selection(side) {
      const grid = this.grid;
      if (!grid) return { selected: [], choices: [] };
      const views = this.config.colors?.[this.color];
      const mockup = views?.[side] ?? (side === 'pocket' ? views?.front : undefined);
      const sleeve = side.endsWith('-sleeve') || side.endsWith('-cuff');
      const available = [];
      const selected = [];
      for (const cell of grid.cells) {
        const { size } = cell.dataset;
        const variant = grid.variantFor(size);
        if (!variant?.a) continue;
        const garment = this.config.sizes[size];
        const exact = (sleeve || this.visual) && mockup?.sizes?.[size];
        let previewScale = sleeve && !exact && Number.isFinite(garment?.sleevePreviewScale)
          ? clamp(garment.sleevePreviewScale, .8, 1) : 1;
        if (this.visual && !sleeve && !exact && this.referenceArea) {
          const area = garment?.chestIn * garment?.lengthIn;
          if (area > 0) previewScale = .65 + .35 * Math.sqrt(area / this.referenceArea);
        }
        const profile = this.visual ? visualProfile(garment, exact || mockup, sleeve, previewScale) :
          sleeve ? garment && sleeveProfile(exact || mockup, this.sleeveSize, this.config.sleeveDpi ?? 300, previewScale)
            : printProfile(garment, side, mockup);
        const choice = { id: variant.id, size, profile };
        if (profile) available.push(choice);
        if (Number(cell.querySelector('[data-sqg-qty]').value) >= 1) selected.push(choice);
      }
      const choices = selected.length ? selected.filter(({ profile }) => profile) : available;
      return { selected, choices };
    }

    uploadField(side, kind) {
      return generatedFields.get(this.querySelector(`[data-cypress-artwork-upload="${side}-${kind}"]`));
    }

    async uploadChanged(event) {
      const target = event.target;
      let wrapper = target.closest?.('.cl-upload--wrapper');
      if (!wrapper && target !== this.form && this.form.contains(target)) {
        const widgets = target.querySelectorAll?.('.cl-upload--wrapper');
        if (widgets?.length === 1) wrapper = widgets[0];
      }
      if (!wrapper || !this.form.contains(wrapper) || wrapper.closest(uploadSelector)) return;
      const side = Object.keys(this.state).find((side) => this.config.fields?.[side] === wrapper.id);
      const file = event.detail;
      if (!side || file?.meta?.variant === 'thumbnail') return;
      const url = imageURL(file?.url)?.href;
      if (!url) return;
      const state = this.state[side];
      if (event.type === 'upload:removed' && state.url !== url) return;
      if (event.type === 'upload:added' && state.url === url) return;
      state.loading?.abort();
      if (this.session?.side === side) {
        if (this.inline) this.clearInlineSession(false);
        else this.dialog.close();
      }
      state.url = null;
      state.image = null;
      state.applied = null;
      state.review = null;
      state.reviewReason = null;
      state.inlineLayout = null;
      state.sizeLayouts = {};
      state.previewOnly = this.inline && event.type === 'upload:added' && file?.meta?.previewOnly === true;
      state.failure = null;
      // Keep the action and its status with the particular original upload.
      wrapper.after(state.action);
      this.refresh();
      if (event.type === 'upload:removed') return;
      state.url = url;
      const loading = new AbortController();
      state.loading = loading;
      try {
        const image = await loadOriginal(url, loading.signal);
        if (!loading.signal.aborted) {
          state.image = image;
          if (this.inline && image && (!state.previewOnly || this.activeSide === side)) this.activateInlineSide(side);
        }
      } catch {
        if (!loading.signal.aborted) state.failure = 'Preview unavailable for this upload. You can still use the original.';
      } finally {
        if (!loading.signal.aborted) this.refresh();
      }
    }

    refresh() {
      const color = this.color;
      if (this.dialog.open && this.session && !this.selectionMatches(this.session)) {
        if (this.inline) this.rememberInline();
        if (this.session.method !== this.method) {
          const state = this.state[this.session.side];
          state.review = structuredClone(this.session.layout);
          state.reviewReason = 'Printing method changed.';
          state.applied = null;
        }
        if (this.inline) this.clearInlineSession(false);
        else this.dialog.close();
      }
      for (const side of Object.keys(this.state)) {
        const state = this.state[side];
        if (state.applied && (state.applied.color !== color || state.applied.method !== this.method)) {
          state.review = state.applied.layout;
          state.reviewReason = state.applied.method !== this.method ? 'Printing method changed.' : 'Color changed.';
          state.applied = null;
        }
        const supported = this.supportsPlacement(side);
        state.placement.hidden = !supported;
        if (this.methodsConfigured) this.originalWrapper(side)?.toggleAttribute('data-artwork-incompatible', !supported);
        if (!supported) {
          state.action.hidden = true;
          continue;
        }
        const { choices, selected } = this.selection(side);
        const available = state.image && choices.length > 0 && selected.every(({ profile }) => profile);
        const missing = state.applied && selected.some(({ id }) => !state.applied.byVariant.has(id));
        const status = state.review ? `${state.reviewReason} Review your design or use the original upload.` :
          missing ? 'Review your design for the selected sizes or use the original upload.' :
          state.applied ? `Design applied for ${state.applied.sizes.join(', ')}.` : state.failure;
        state.open.hidden = !available;
        state.open.disabled = Boolean(this.saving || this.opening);
        state.original.hidden = !state.applied && !state.review;
        state.status.hidden = !status;
        state.status.textContent = status || '';
        state.action.hidden = !available && !status;
      }
      this.cuffs.hidden = !['left-cuff', 'right-cuff'].some((side) => this.supportsPlacement(side));
      if (this.inline) {
        if (!this.supportsPlacement(this.activeSide || 'front')) {
          this.activeSide = Object.keys(this.state).find(side => this.supportsPlacement(side));
        }
        this.dispatchEvent(new CustomEvent('cypress:refresh'));
        if (!this.session && !this.opening && !this.saving && !this.committing && !this.inlineQueued) {
          this.inlineQueued = true;
          queueMicrotask(() => {
            this.inlineQueued = false;
            const side = this.activeSide || 'front';
            if (!this.session && this.supportsPlacement(side) && this.state[side]?.image && !this.state[side].failure) this.open(side);
          });
        }
      }
    }

    useOriginal(side) {
      this.state[side].applied = null;
      this.state[side].review = null;
      this.refresh();
      const state = this.state[side];
      (state.open.hidden ? this.form.querySelector('[data-add-to-cart]') : state.open)?.focus();
    }

    selectionMatches(session) {
      if (this.color !== session.color || this.method !== session.method) return false;
      const { selected } = this.selection(session.side);
      return selected.length === session.selected.length &&
        selected.every(({ id }, index) => id === session.selected[index].id);
    }

    async open(side) {
      const state = this.state[side];
      const { choices, selected } = this.selection(side);
      if (!this.supportsPlacement(side) || !state.image || !choices.length ||
          selected.some(({ profile }) => !profile) || this.saving || this.opening) return;
      if (this.inline) {
        this.clearInlineSession();
        this.activeSide = side;
      }
      const pickedSize = this.grid.selectedOptions()[this.grid.sizeIndex];
      const preview = choices.find(({ size }) => size === pickedSize) || choices[0];
      const { image: original, url } = state;
      const color = this.color;
      const method = this.method;
      const print = this.methodConfig?.output !== 'proof';
      this.opening = true;
      this.refresh();
      try {
        const urls = new Set(choices.map(({ profile }) => profile.url.href));
        const [loaded] = await Promise.all([
          Promise.all([...urls].map(async (href) => [href, await loadImage(href)])),
          ...Object.entries(fonts).map(([name, weight]) => document.fonts.load(`${weight} 16px "${name}"`))
        ]);
        if (!this.isConnected || state.url !== url || (this.inline && this.activeSide !== side) ||
            !this.selectionMatches({ side, color, method, selected })) return;
        const mockups = new Map(loaded);
        for (const { profile } of choices) {
          profile.mockup = mockups.get(profile.url.href);
          profile.proof = fitProof(profile, profile.mockup);
        }
        if (choices.some(({ profile }) => !profile.proof)) {
          state.failure = 'This garment preview is unavailable. You can still use the original upload.';
          return;
        }
        const ratio = original.naturalWidth / original.naturalHeight;
        const dimensions = (selected.length ? selected : [preview]).map(({ profile }) => profile);
        const width = Math.min(...dimensions.map(({ widthIn }) => widthIn));
        const height = Math.min(...dimensions.map(({ heightIn }) => heightIn));
        const artWidth = Math.min(width, height * ratio) * .75;
        const layout = structuredClone((this.inline && state.inlineLayout) || state.applied?.layout || state.review || {
          art: { width: artWidth, x: (width - artWidth) / 2, y: (height - artWidth / ratio) / 2 },
          text: { value: '', font: 'Poppins', color: '#0a214b', size: .75, x: .25, y: .25 }
        });
        this.session = { side, color, method, print, url, choices, selected, preview, original, ratio, layout,
          textOpen: Boolean(layout.text.value), files: new Map() };
        if (this.inline) {
          this.session.perSize = !this.applyAll;
          this.session.sizeLayouts = structuredClone(state.sizeLayouts || {});
        }
        if (this.visual) {
          const { profile } = preview;
          const presets = this.recommendations(side);
          const buttons = presets.map(({ key, width, height }) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn--secondary';
            button.dataset.artworkPreset = key;
            button.textContent = `${presetLabels[key]} · ${width} × ${height} in`;
            return button;
          });
          const group = this.querySelector('[data-artwork-presets]');
          group.replaceChildren(...buttons);
          this.querySelector('[data-artwork-recommendations]').hidden = buttons.length === 0;
          if (layout.space) {
            this.session.layout = layoutForProfile(this.context, this.session, profile);
          } else {
            layout.space = { widthIn: profile.widthIn, heightIn: profile.heightIn };
            const initial = presets[0];
            layout.art.width = initial ? Math.min(initial.width, initial.height * ratio) * .75 : artWidth;
            const center = this.preferredCenter(side, profile);
            layout.art.x = center.x - layout.art.width / 2;
            layout.art.y = center.y - layout.art.width / ratio / 2;
            this.fitLayer(layout.art);
            layout.text.x = layout.art.x;
            layout.text.y = layout.art.y + layout.art.width / ratio + .25;
          }
        }
        this.sizeSelect.replaceChildren(...choices.map(({ size }) => new Option(size, size)));
        this.sizeSelect.value = preview.size;
        this.querySelector('[data-artwork-title]').textContent = `Preview and Edit · ${labels[side]}`;
        this.querySelector('[data-artwork-message]').textContent = '';
        if (this.inline) this.dialog.setAttribute('open', '');
        else this.dialog.showModal();
        this.dialog.querySelector('.cypress-artwork__body').scrollTop = 0;
        this.updateControls();
      } catch {
        if (state.url === url && (!this.inline || this.activeSide === side) &&
            this.selectionMatches({ side, color, method, selected })) {
          state.failure = 'The garment preview could not load. Try again or use your original upload.';
        }
      } finally {
        this.opening = false;
        this.refresh();
      }
    }

    recommendations(side) {
      const keys = side === 'front' ? ['front', 'left-chest', 'right-chest'] :
        [side.endsWith('-sleeve') ? `${this.config.sleeveStyle}-sleeve` : side];
      const designSizes = this.methodConfig?.designSizes ?? this.config.designSizes;
      return keys.flatMap((key) => {
        const size = designSizes?.[key];
        if (!Array.isArray(size)) return [];
        const [width, height] = size;
        return [width, height].every((value) => Number.isFinite(value) && value > 0) ? [{ key, width, height }] : [];
      });
    }

    fabricCenter({ points }) {
      const bounds = designBounds(points.map((point) => ({ ...point, width: 0, height: 0 })));
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    }

    preferredCenter(side, profile) {
      if (side === 'pocket') return { x: profile.widthIn * .64, y: profile.heightIn * .30 };
      return this.fabricCenter(profile);
    }

    fitLayer(layer, x = layer.x, y = layer.y) {
      const { layout, ratio, preview: { profile } } = this.session;
      const dimensions = layer === layout.art ? { width: layer.width, height: layer.width / ratio } :
        textBounds(this.context, layer);
      const position = fitPosition(profile, { x, y, ...dimensions });
      Object.assign(layer, position || { x, y });
    }

    resizeDesign(axis, requested, preset) {
      const session = this.session;
      const { layout, preview: { profile } } = session;
      const bounds = designBounds(designLayers(this.context, session));
      const scale = preset ? Math.min(preset.width / bounds.width, preset.height / bounds.height) : requested / bounds[axis];
      const width = bounds.width * scale;
      const height = bounds.height * scale;
      if (![width, height].every((size) => Number.isFinite(size) && size > 0) ||
          (session.print && !printPixels(width, height, profile.dpi))) {
        session.error = session.print ? 'Enter a positive design size that can be saved at 300 DPI.' :
          'Enter a positive design size.';
        this.updateControls();
        return;
      }
      const middleX = bounds.x + bounds.width / 2;
      const middleY = bounds.y + bounds.height / 2;
      const chest = ['left-chest', 'right-chest'].includes(preset?.key);
      const centered = preset?.key === 'front' ? this.fabricCenter(profile) : null;
      const centerX = chest ? profile.widthIn * (preset.key === 'left-chest' ? .64 : .36) : centered?.x ?? middleX;
      const centerY = chest ? profile.heightIn * .30 : centered?.y ?? middleY;
      if (preset?.key) layout.position = preset.key;
      for (const layer of [layout.art, layout.text]) {
        layer.x = centerX + (layer.x - middleX) * scale;
        layer.y = centerY + (layer.y - middleY) * scale;
      }
      layout.art.width *= scale;
      if (layout.text.value.trim()) layout.text.size *= scale;
      const next = designBounds(designLayers(this.context, session));
      const position = fitPosition(profile, next);
      if (position) shiftLayout(layout, position.x - next.x, position.y - next.y);
      this.edit();
    }

    updateControls() {
      const session = this.session;
      const { layout, ratio, preview } = session;
      const { profile } = preview;
      const { art, text } = layout;
      const maxWidth = Math.min(profile.widthIn, profile.heightIn * ratio);
      const bounds = textBounds(this.context, text);
      const oversize = this.oversize();
      this.setRange('artWidth', art.width, maxWidth, Math.min(.1, maxWidth));
      this.setRange('artX', art.x, profile.widthIn - art.width);
      this.setRange('artY', art.y, profile.heightIn - art.width / ratio);
      this.setRange('textSize', text.size, Math.min(profile.widthIn, profile.heightIn), this.visual ? .01 : .1);
      this.setRange('textX', text.x, profile.widthIn - bounds.width);
      this.setRange('textY', text.y, profile.heightIn - bounds.height);
      for (const key of ['text', 'font', 'color']) {
        const value = key === 'text' ? text.value : text[key];
        if (this.controls[key].value !== value) this.controls[key].value = value;
      }
      this.querySelector('[data-artwork-width]').textContent = `${inches(art.width)} in`;
      this.querySelector('[data-artwork-text-size]').textContent = `${inches(text.size)} in`;
      this.controls.font.style.fontFamily = text.font;
      this.querySelector('[data-artwork-add-text]').hidden = session.textOpen;
      this.querySelector('[data-artwork-text-controls]').hidden = !session.textOpen;
      this.sizeSelect.disabled = this.saving || session.choices.length === 1;
      const colorName = session.color === 'Midnighth' ? 'Midnight' : session.color;
      this.querySelector('[data-artwork-print-area]').textContent = this.visual ? `${colorName} · ${preview.size}` :
        `${colorName} · ${preview.size} · ${inches(profile.widthIn)} × ${inches(profile.heightIn)} in print area`;
      let exportable = true;
      if (this.visual) {
        const { width, height } = designBounds(designLayers(this.context, session));
        this.querySelector('[data-artwork-dimension="width"]').value = inches(width);
        this.querySelector('[data-artwork-dimension="height"]').value = inches(height);
        exportable = !session.print || Boolean(printPixels(width, height, profile.dpi));
      }
      this.querySelector('[data-artwork-apply]').disabled = Boolean(this.saving || oversize.length || !exportable);
      this.querySelector('[data-artwork-message]').textContent = this.saving ? 'Saving your design…' :
        oversize.length ? `Adjust the design to fit ${this.visual ? 'the garment' : 'the print area'} for ${oversize.join(', ')}.` :
          !exportable ? 'Adjust the design size to save it at 300 DPI.' : session.error || '';
      drawProof(this.canvas, { ...session, profile }, true);
      if (this.inline) this.dispatchEvent(new CustomEvent('cypress:preview'));
    }

    oversize() {
      const { layout, ratio, preview, selected } = this.session;
      const targets = selected.length ? selected : [preview];
      if (this.visual) {
        return targets.filter(({ profile }) => {
          const layout = layoutForProfile(this.context, this.session, profile);
          return designLayers(this.context, { ...this.session, layout }).some((layer) => !fitsFabric(profile, layer));
        }).map(({ size }) => size);
      }
      const bounds = textBounds(this.context, layout.text);
      const fits = (layer, width, height, profile) => layer.x >= 0 && layer.y >= 0 &&
        layer.x + width <= profile.widthIn + 1e-6 && layer.y + height <= profile.heightIn + 1e-6;
      return targets.filter(({ profile }) =>
        !fits(layout.art, layout.art.width, layout.art.width / ratio, profile) ||
        (layout.text.value.trim() && !fits(layout.text, bounds.width, bounds.height, profile))
      ).map(({ size }) => size);
    }

    setRange(key, value, max, min = 0) {
      const input = this.controls[key];
      input.min = min;
      input.max = Math.max(min, max);
      input.step = '0.01';
      input.value = value;
      const movement = this.visual && /[XY]$/.test(key);
      input.setAttribute('aria-valuetext', movement ?
        `${Math.round(100 * clamp(value / Math.max(max, .01), 0, 1))}%` : `${inches(value)} inches`);
    }

    changeControl(control) {
      const key = control.dataset.artworkControl;
      if (!key || !this.session || this.saving) return;
      const { layout: { art, text }, preview: { profile }, ratio } = this.session;
      if (key === 'artWidth') {
        art.width = Number(control.value);
        art.x = clamp(art.x, 0, profile.widthIn - art.width);
        art.y = clamp(art.y, 0, profile.heightIn - art.width / ratio);
      } else if (key.startsWith('art')) {
        art[key.slice(3).toLowerCase()] = Number(control.value);
      } else if (key.startsWith('text') && key !== 'text') {
        text[key.slice(4).toLowerCase()] = Number(control.value);
      } else {
        text[key === 'text' ? 'value' : key] = control.value;
      }
      if (this.visual) this.fitLayer(key.startsWith('art') ? art : text);
      this.edit();
    }

    dialogClick(event) {
      const button = event.target.closest('button');
      if (!button || !this.session) return;
      if (button.hasAttribute('data-artwork-close')) {
        this.dialog.close();
        return;
      }
      if (this.saving) return;
      const { layout, preview: { profile }, ratio } = this.session;
      if (button.hasAttribute('data-artwork-apply')) {
        this.apply();
        return;
      }
      if (button.dataset.artworkPreset) {
        const preset = this.recommendations(this.session.side).find(({ key }) => key === button.dataset.artworkPreset);
        if (preset) this.resizeDesign(null, null, preset);
        return;
      }
      if (button.hasAttribute('data-artwork-center')) {
        if (this.visual) {
          const center = this.fabricCenter(profile);
          this.fitLayer(layout.art, center.x - layout.art.width / 2, center.y - layout.art.width / ratio / 2);
        } else {
          layout.art.x = Math.max(0, (profile.widthIn - layout.art.width) / 2);
          layout.art.y = Math.max(0, (profile.heightIn - layout.art.width / ratio) / 2);
        }
      }
      if (button.hasAttribute('data-artwork-add-text')) this.session.textOpen = true;
      if (button.hasAttribute('data-artwork-remove-text')) {
        layout.text.value = '';
        this.session.textOpen = false;
      }
      this.edit();
      if (button.hasAttribute('data-artwork-add-text')) this.controls.text.focus({ preventScroll: true });
      if (button.hasAttribute('data-artwork-remove-text')) this.querySelector('[data-artwork-add-text]').focus({ preventScroll: true });
    }

    edit() {
      this.session.files.clear();
      this.session.revision = null;
      this.session.error = '';
      this.rememberInline();
      this.updateControls();
    }

    point(event) {
      const rect = this.canvas.getBoundingClientRect();
      const { proof, widthIn, heightIn } = this.session.preview.profile;
      const [x, y, width, height] = proof.area;
      return {
        x: ((event.clientX - rect.left) * proof.width / rect.width - x) / width * widthIn,
        y: ((event.clientY - rect.top) * proof.height / rect.height - y) / height * heightIn
      };
    }

    startDrag(event) {
      if (!this.session || this.saving || this.pointer || event.button !== 0) return;
      const { layout, ratio } = this.session;
      const { x, y } = this.point(event);
      const hit = (layer, width, height) => width > 0 && height > 0 &&
        x >= layer.x && x <= layer.x + width && y >= layer.y && y <= layer.y + height;
      const bounds = textBounds(this.context, layout.text);
      const layer = hit(layout.text, bounds.width, bounds.height) ? layout.text :
        hit(layout.art, layout.art.width, layout.art.width / ratio) ? layout.art : null;
      if (!layer) return;
      const width = layer === layout.text ? bounds.width : layout.art.width;
      const height = layer === layout.text ? bounds.height : layout.art.width / ratio;
      this.pointer = { id: event.pointerId, layer, width, height, x: x - layer.x, y: y - layer.y };
      this.canvas.setPointerCapture(event.pointerId);
    }

    moveDrag(event) {
      if (!this.session || this.saving || this.pointer?.id !== event.pointerId) return;
      const { x, y } = this.point(event);
      const { profile } = this.session.preview;
      const pointer = this.pointer;
      if (this.visual) this.fitLayer(pointer.layer, x - pointer.x, y - pointer.y);
      else {
        pointer.layer.x = clamp(x - pointer.x, 0, profile.widthIn - pointer.width);
        pointer.layer.y = clamp(y - pointer.y, 0, profile.heightIn - pointer.height);
      }
      this.edit();
    }

    async apply() {
      const session = this.session;
      const { side, color, method, print, layout, files, selected, preview } = session;
      const state = this.state[side];
      const button = this.querySelector('[data-artwork-apply]');
      if (this.inline && state.previewOnly) return;
      const valid = () => this.session === session && this.dialog.open && state.url === session.url &&
        this.selectionMatches(session);
      if (!valid() || button.disabled) return;
      this.saving = true;
      session.error = '';
      this.querySelectorAll('[data-artwork-controls]').forEach((fieldset) => { fieldset.disabled = true; });
      this.updateControls();
      try {
        if (layout.text.value.trim()) {
          await document.fonts.load(`${fonts[layout.text.font]} 16px "${layout.text.font}"`, layout.text.value.trim());
          if (!valid()) return;
          this.updateControls();
          if (this.oversize().length) return;
        }
        if (this.visual && print) {
          const { width, height } = designBounds(designLayers(this.context, session));
          if (!printPixels(width, height, preview.profile.dpi)) return;
        }
        const revision = session.revision ||= crypto.randomUUID();
        const targets = selected.length ? selected : [preview];
        const byVariant = new Map();
        const keys = fileKeys(side);
        for (const { id, profile } of targets) {
          const layout = layoutForProfile(this.context, session, profile);
          const design = { ...session, layout, profile };
          const properties = lineArtworkProperties(this.context, design, profile);
          for (const kind of print ? ['proof', 'print'] : ['proof']) {
            // A visual design keeps its dimensions when only the preview placement changes.
            const key = kind === 'proof' ? `proof:${id}` : session.perSize ? `print:${id}` : profile.visual ? 'print' :
              `print:${profile.widthIn}:${profile.heightIn}:${profile.dpi}`;
            if (!files.has(key)) {
              if (!valid()) return;
              const field = this.uploadField(side, kind);
              if (!field) throw new Error('The file uploader is unavailable.');
              const blob = await renderFile(design, kind);
              if (!valid()) return;
              const file = await field.uploadFile(new File([blob], `${side}-${kind}-${id}-${revision}.png`, { type: 'image/png' }));
              const url = imageURL(file?.url);
              if (!url || url.protocol !== 'https:') throw new Error('The upload did not return a file link.');
              files.set(key, url.href);
            }
            properties[keys[kind]] = files.get(key);
          }
          byVariant.set(id, properties);
        }
        if (!valid()) return;
        state.applied = { color, method, layout: structuredClone(layout), byVariant, revision, sizes: targets.map(({ size }) => size) };
        state.review = null;
        state.failure = null;
        if (this.inline) this.rememberInline();
        else this.dialog.close();
      } catch {
        session.error = this.inline ? 'Your design could not be prepared. Select Add to cart to retry.' :
          'Your design could not be saved. Select Apply to retry, or cancel to return to the product.';
      } finally {
        this.saving = false;
        this.querySelectorAll('[data-artwork-controls]').forEach((fieldset) => { fieldset.disabled = false; });
        if (this.dialog.open && this.session === session) this.updateControls();
        this.refresh();
      }
    }

    rememberSize() {
      if (this.inline && this.session?.perSize) {
        this.session.sizeLayouts[this.session.preview.size] = structuredClone(this.session.layout);
      }
    }

    rememberInline() {
      if (!this.inline || !this.session) return;
      this.rememberSize();
      const state = this.state[this.session.side];
      state.inlineLayout = structuredClone(this.session.layout);
      state.sizeLayouts = structuredClone(this.session.sizeLayouts || {});
    }

    clearInlineSession(remember = true) {
      if (remember) this.rememberInline();
      this.session = null;
      this.pointer = null;
      this.dialog.removeAttribute('open');
    }

    activateInlineSide(side) {
      if (!this.inline || !this.supportsPlacement(side)) return;
      this.clearInlineSession();
      this.activeSide = side;
      if (this.committing) this.pendingInlineSide = side;
      this.refresh();
    }

    async commitInline() {
      if (!this.inline) return true;
      if (!Object.keys(this.state).some(side => this.hasOrderArtwork(side))) {
        this.grid.showError('Upload artwork or choose Use this sample for at least one print area.');
        return false;
      }
      if (this.opening || this.saving || this.committing) return false;
      this.rememberInline();
      const previous = this.activeSide;
      this.committing = true;
      try {
        for (const [side, state] of Object.entries(this.state)) {
          if (!this.hasOrderArtwork(side)) continue;
          if (!state.image) throw new Error(state.failure ? 'Replace the artwork file to load its preview.' : 'Wait for the artwork preview to load.');
          await this.open(side);
          if (this.session?.side !== side || this.oversize().length) {
            throw new Error('Adjust the design to fit every selected size.');
          }
          await this.apply();
          if (this.session?.error || !state.applied || this.session?.side !== side) {
            throw new Error(this.session?.error || 'Your selection changed. Add to cart again to prepare the updated design.');
          }
        }
        return true;
      } catch (error) {
        this.grid.showError(error.message);
        return false;
      } finally {
        const restore = this.pendingInlineSide || previous;
        this.pendingInlineSide = null;
        this.committing = false;
        if (restore && this.state[restore]?.image) await this.open(restore);
        else if (restore) this.activateInlineSide(restore);
      }
    }

    prepareCart(properties, grid) {
      // Upload-Lift may add properties for partial uploads, drafts and prior revisions.
      // The cart should only receive generated URLs from the committed revision.
      for (const side of sides) {
        for (const key of Object.values(fileKeys(side))) delete properties[key];
      }
      for (const input of this.querySelectorAll('[data-artwork-uploads] [name^="properties["]')) {
        const key = input.name.match(/^properties\[(.+)\]$/)?.[1];
        if (key) delete properties[key];
      }
      if (!this.listeners) return;
      if (this.saving) return { error: 'Please wait while your design is being saved.' };
      this.refresh();
      const states = [];
      for (const [side, state] of Object.entries(this.state)) {
        if (this.supportsPlacement(side) && !state.previewOnly) {
          states.push(state);
          continue;
        }
        delete properties[`${labels[side]} upload`];
        for (const input of this.originalWrapper(side)?.querySelectorAll('[name^="properties["]') ?? []) {
          const key = input.name.match(/^properties\[(.+)\]$/)?.[1];
          if (key) delete properties[key];
        }
      }
      if (this.inline && !Object.keys(this.state).some(side => this.hasOrderArtwork(side))) {
        return { error: 'Upload artwork or choose Use this sample for at least one print area.' };
      }
      if (this.inline && states.some(state => state.url && !state.applied)) {
        return { error: 'Your artwork changed. Select Add to cart again to prepare every included print area.' };
      }
      const pending = states.find((state) => state.review);
      if (pending) return { error: `${pending.reviewReason} Review your design or choose Use original only.` };
      if (this.method) properties['Print method'] = methodLabels[this.method];
      const applied = states.map((state) => state.applied).filter(Boolean);
      if (!applied.length) return;
      const revision = applied.map(({ revision }) => revision).join('/');
      const byVariant = new Map();
      for (const { id } of grid.lines) {
        const designs = applied.map((design) => design.byVariant.get(id));
        if (designs.some((design) => !design)) {
          return { error: 'Review your design for all selected sizes or choose Use original only.' };
        }
        byVariant.set(id, Object.assign({ '_Cypress design revision': revision }, ...designs));
      }
      return { byVariant };
    }
  }

  customElements.define('cypress-artwork-editor', CypressArtworkEditor);
})();
