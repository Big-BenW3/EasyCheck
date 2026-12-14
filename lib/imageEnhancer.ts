export type EnhancedImage = {
  name: string;
  dataUrl: string;
  likelyBlurry: boolean;
  sharpness: number;
  width: number;
  height: number;
};

function laplacianVariance(pixels: Uint8ClampedArray, width: number, height: number) {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] = pixels[p] * 0.299 + pixels[p + 1] * 0.587 + pixels[p + 2] * 0.114;
  }

  let sum = 0;
  let squared = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const laplacian = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
      sum += laplacian;
      squared += laplacian * laplacian;
      count++;
    }
  }
  if (!count) return 0;
  const mean = sum / count;
  return squared / count - mean * mean;
}

export async function enhanceImage(file: File): Promise<EnhancedImage> {
  const bitmap = await createImageBitmap(file);
  // Keep enough pixels for small print: cap the long edge at 2560px so a
  // 4000px phone photo keeps ~64% of its linear resolution instead of 40%.
  const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is unavailable");

  context.filter = "contrast(1.15) grayscale(0.85)";
  context.drawImage(bitmap, 0, 0, width, height);
  context.filter = "none";

  const image = context.getImageData(0, 0, width, height);
  const pixels = image.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const luminance = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = luminance;
  }
  context.putImageData(image, 0, 0);

  const sharpness = laplacianVariance(pixels, width, height);
  bitmap.close();

  return {
    name: file.name,
    dataUrl: canvas.toDataURL("image/jpeg", 0.9),
    likelyBlurry: sharpness < 180,
    sharpness: Math.round(sharpness),
    width,
    height
  };
}
