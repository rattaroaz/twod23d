export function computeImageHash(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  const len = bytes.length;

  if (len <= 4096) {
    for (let i = 0; i < len; i++) {
      hash ^= bytes[i];
      hash = Math.imul(hash, 0x01000193);
    }
  } else {
    const step = Math.floor(len / 1024);
    for (let i = 0; i < 1024; i++) {
      const idx = i * step;
      hash ^= bytes[idx];
      hash = Math.imul(hash, 0x01000193);
    }
  }

  hash ^= len;
  return hash & 0x7fffffff;
}
