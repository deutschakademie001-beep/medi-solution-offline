import { Capacitor, registerPlugin } from '@capacitor/core';

interface FileSaverPluginInterface {
  saveFile(options: {
    base64: string;
    filename: string;
    mimeType: string;
  }): Promise<{ saved: boolean; location?: string; uri?: string }>;
  shareFile(options: {
    base64: string;
    filename: string;
    mimeType: string;
    title?: string;
    text?: string;
  }): Promise<{ shared: boolean }>;
}

const FileSaverNative = registerPlugin<FileSaverPluginInterface>('FileSaver');

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function saveBinaryFile(
  bytes: Uint8Array,
  filename: string,
  mimeType: string
): Promise<{ location?: string }> {
  if (Capacitor.isNativePlatform()) {
    const base64 = uint8ArrayToBase64(bytes);
    const res = await FileSaverNative.saveFile({ base64, filename, mimeType });
    return { location: res.location };
  }

  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return {};
}

export async function shareBinaryFile(
  bytes: Uint8Array,
  filename: string,
  mimeType: string,
  title?: string,
  text?: string
): Promise<'shared' | 'downloaded'> {
  if (Capacitor.isNativePlatform()) {
    const base64 = uint8ArrayToBase64(bytes);
    await FileSaverNative.shareFile({ base64, filename, mimeType, title, text });
    return 'shared';
  }

  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const file = new File([blob], filename, { type: mimeType });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({
      files: [file],
      title: title || filename,
      text,
    });
    return 'shared';
  }

  await saveBinaryFile(bytes, filename, mimeType);
  return 'downloaded';
}
