/**
 * Client-side canvas image resizer/compressor for Host custom art uploads.
 * Keeps images crisp inside mobile cards while staying well under WebSocket frame limits.
 */
export async function resizeImageToDataUrl(
  file: File,
  maxDim = 380,
  quality = 0.78
): Promise<{ id: string; title: string; dataUrl: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Failed to decode image ${file.name}`));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const compressed = canvas.toDataURL('image/jpeg', quality);
  const title = file.name.replace(/\.[^.]+$/, '').slice(0, 32) || 'Custom Piece';
  const id = `art_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  return { id, title, dataUrl: compressed };
}
