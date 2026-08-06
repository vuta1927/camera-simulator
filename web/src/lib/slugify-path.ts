/**
 * Derives an RTSP path suggestion from a human stream name.
 * Output always matches the server's PATH_RE: ^[a-zA-Z0-9_-]{1,64}$
 * (diacritics stripped so Vietnamese names slug cleanly).
 */
export function slugifyPath(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // strip combining diacritics
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-') // anything invalid → dash
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 64);
}
