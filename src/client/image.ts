/** 画像ファイルを正方形にトリミングして縮小し、JPEG の data URL にする */
export async function resizeToDataUrl(file: File, size = 256, quality = 0.85): Promise<string> {
  const bitmap = await loadImage(file);
  const w = bitmap.width;
  const ht = bitmap.height;
  const side = Math.min(w, ht);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(bitmap, (w - side) / 2, (ht - side) / 2, side, side, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", quality);
}

async function loadImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if ("createImageBitmap" in window) {
    try {
      // EXIF の向きを反映
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      /* fallback */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 写真: 長辺 maxEdge に縮小した JPEG の data URL */
export async function resizePhoto(file: File, maxEdge = 1280, quality = 0.8): Promise<string> {
  const img = await loadImage(file);
  const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale);
  const ht = Math.round(img.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = ht;
  canvas.getContext("2d")!.drawImage(img, 0, 0, w, ht);
  let q = quality;
  let url = canvas.toDataURL("image/jpeg", q);
  while (url.length > 1400 * 1024 && q > 0.4) url = canvas.toDataURL("image/jpeg", (q -= 0.1));
  return url;
}
