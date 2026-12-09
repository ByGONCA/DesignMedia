function quantizeImageData(data) {
  const buckets = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = Math.min(255, Math.round(data[i] / 24) * 24);
    const g = Math.min(255, Math.round(data[i + 1] / 24) * 24);
    const b = Math.min(255, Math.round(data[i + 2] / 24) * 24);
    const key = (r << 16) | (g << 8) | b;
    buckets.set(key, (buckets.get(key) || 0) + 1);
  }

  const sorted = Array.from(buckets.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([key]) => [(key >> 16) & 255, (key >> 8) & 255, key & 255]);

  const distinct = [];
  for (const rgb of sorted) {
    const tooClose = distinct.some(
      (d) => Math.abs(d[0] - rgb[0]) + Math.abs(d[1] - rgb[1]) + Math.abs(d[2] - rgb[2]) < 75
    );
    if (!tooClose) {
      distinct.push(rgb);
      if (distinct.length >= 5) break;
    }
  }

  return distinct.map(
    ([r, g, b]) =>
      '#' +
      [r, g, b]
        .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
        .join('')
  );
}

/**
 * Extracts up to 5 dominant hex colors with minimal RAM/CPU overhead.
 * Uses createImageBitmap with native 32x32 downscale for File/Blob inputs
 * so 4K/8K screenshots never allocate full-res bitmaps in JS/DOM memory.
 */
export async function extractPaletteFromSource(source) {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (source instanceof File || source instanceof Blob) {
    if (!source.type.startsWith('image/')) return [];
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(source, {
          resizeWidth: size,
          resizeHeight: size,
          resizeQuality: 'low',
        });
        ctx.drawImage(bitmap, 0, 0, size, size);
        bitmap.close();
        return quantizeImageData(ctx.getImageData(0, 0, size, size).data);
      } catch {
        // fallback below
      }
    }
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let objectUrl = null;

    if (source instanceof File || source instanceof Blob) {
      objectUrl = URL.createObjectURL(source);
      img.src = objectUrl;
    } else if (typeof source === 'string' && source) {
      img.src = source;
    } else {
      resolve([]);
      return;
    }

    img.onload = () => {
      try {
        ctx.drawImage(img, 0, 0, size, size);
        const result = quantizeImageData(ctx.getImageData(0, 0, size, size).data);
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        resolve(result);
      } catch {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        resolve([]);
      }
    };

    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve([]);
    };
  });
}
