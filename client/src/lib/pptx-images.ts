/** PowerPoint supports native PNG/JPEG bytes; do not silently flatten 4K to 900px. */
export async function preparePptxImage(src: string): Promise<string> {
  if (!src) return src;
  const raster = src.match(/^data:image\/(?:png|jpeg|jpg);base64,([A-Za-z0-9+/=\r\n]+)$/i)?.[1];
  if (raster?.startsWith("iVBORw0KGgo")) return `data:image/png;base64,${raster}`;
  if (raster?.startsWith("/9j/")) return `data:image/jpeg;base64,${raster}`;
  // Re-encode unsupported formats/URLs only, at their actual dimensions.
  return new Promise(resolve => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) { resolve(src); return; }
        context.drawImage(image, 0, 0);
        resolve(canvas.toDataURL("image/png"));
      } catch { resolve(src); }
    };
    image.onerror = () => resolve(src);
    image.src = src;
  });
}

/** Fit native bytes into a slide box without stretching a portrait chart. */
export async function fitPptxImage(src: string, x: number, y: number, w: number, h: number) {
  const data = await preparePptxImage(src);
  const dimensions = await new Promise<{width: number; height: number}>((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => { image.src = ""; reject(new Error("The slide image took too long to load.")); }, 20_000);
    image.onload = () => { clearTimeout(timer); resolve({width: image.naturalWidth, height: image.naturalHeight}); };
    image.onerror = () => { clearTimeout(timer); reject(new Error("A slide image could not be loaded.")); };
    image.src = data;
  });
  const scale = Math.min(w / dimensions.width, h / dimensions.height);
  if (!Number.isFinite(scale) || scale <= 0) throw new Error("A slide image has invalid dimensions.");
  const width = dimensions.width * scale, height = dimensions.height * scale;
  return {data, x: x + (w - width) / 2, y: y + (h - height) / 2, w: width, h: height};
}
