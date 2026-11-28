interface SamplePdfJsonPayload {
  sampleId: string;
  fileName: string;
  mimeType: string;
  byteLength: number;
  base64: string;
}

const sampleFileCache = new Map<string, File>();

export function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  const binaryString = window.atob(cleaned);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return window.btoa(binary);
}

export async function fetchSamplePdfAsFile(sampleId: string): Promise<File> {
  const key = sampleId.toLowerCase();
  const cached = sampleFileCache.get(key);
  if (cached) {
    return cached;
  }

  const res = await fetch(`/api/samples/${encodeURIComponent(key)}/json`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch sample invoice (${res.status})`);
  }

  const payload = (await res.json()) as SamplePdfJsonPayload;
  if (!payload.base64) {
    throw new Error('Sample PDF payload missing base64 data');
  }

  const bytes = base64ToUint8Array(payload.base64);

  // Verify %PDF- magic header directly in browser memory before constructing File
  if (
    bytes.length < 5 ||
    bytes[0] !== 0x25 || // %
    bytes[1] !== 0x50 || // P
    bytes[2] !== 0x44 || // D
    bytes[3] !== 0x46 || // F
    bytes[4] !== 0x2d // -
  ) {
    throw new Error('Decoded sample file did not match valid %PDF- header');
  }

  const copyBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copyBuffer).set(bytes);

  const file = new File([copyBuffer], payload.fileName || `${key}.pdf`, {
    type: 'application/pdf',
  });
  sampleFileCache.set(key, file);
  return file;
}

export async function triggerVerifiedFileDownload(file: File): Promise<void> {
  const arrayBuf = await file.arrayBuffer();
  const blob = new Blob([arrayBuf], {
    type: file.type || 'application/octet-stream',
  });
  const blobUrl = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = file.name || 'invoice.pdf';
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  // Keep blob URL alive long enough for browser download manager to finish flushing bytes to disk
  window.setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 30_000);
}

export async function downloadSamplePdfById(sampleId: string): Promise<void> {
  const file = await fetchSamplePdfAsFile(sampleId);
  await triggerVerifiedFileDownload(file);
}
