import {outputImageSize} from "../../../shared/lesson-quality";

type ExportEnvironment = {
  canvas(): HTMLCanvasElement;
  image(): HTMLImageElement;
  link(): HTMLAnchorElement;
  serialize(svg: SVGSVGElement): string;
  createUrl(blob: Blob): string;
  revokeUrl(url: string): void;
};

/** The complete JPEG download path, shared with the saved-document regression. */
export async function downloadMindmapImage(svg: SVGSVGElement, saved: any, environment?: ExportEnvironment) {
  const env = environment ?? {
    canvas: () => document.createElement("canvas"), image: () => new Image(),
    link: () => document.createElement("a"),
    serialize: (node: SVGSVGElement) => new XMLSerializer().serializeToString(node),
    createUrl: (blob: Blob) => URL.createObjectURL(blob), revokeUrl: (url: string) => URL.revokeObjectURL(url),
  };
  const parts = (svg.getAttribute("viewBox") || "0 0 1500 1300").trim().split(/[\s,]+/);
  const width = Number(parts[2]), height = Number(parts[3]);
  // Generated records nest the selection in options. Older records may have
  // the original top-level field, or neither (the legacy double-size export).
  const quality = saved?.options?.imageQuality ?? saved?.imageQuality;
  const output = outputImageSize(width, height, quality);
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  const svgUrl = env.createUrl(new Blob([env.serialize(clone)], {type: "image/svg+xml;charset=utf-8"}));
  await new Promise<void>((resolve, reject) => {
    const image = env.image();
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      env.revokeUrl(svgUrl);
      if (error) reject(error); else resolve();
    };
    const timer = setTimeout(() => finish(new Error("The mind-map export took too long. Please retry.")), 20_000);
    image.onerror = () => finish(new Error("The mind map could not be rendered for download."));
    image.onload = () => {
      if (settled) return;
      try {
        const canvas = env.canvas();
        canvas.width = output.width;
        canvas.height = output.height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Your browser could not create the download canvas.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.scale(canvas.width / width, canvas.height / height);
        context.drawImage(image, 0, 0, width, height);
        canvas.toBlob(blob => {
          if (settled) return;
          if (!blob) { finish(new Error("The browser could not encode the mind-map download.")); return; }
          const link = env.link(), url = env.createUrl(blob);
          link.href = url;
          link.download = `brightboard-mindmap-${Date.now()}.jpg`;
          try { link.click(); finish(); } catch (error) { finish(error as Error); }
          finally { env.revokeUrl(url); }
        }, "image/jpeg", 0.95);
      } catch (error) { finish(error as Error); }
    };
    image.src = svgUrl;
  });
}
