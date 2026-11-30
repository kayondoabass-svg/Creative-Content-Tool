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
