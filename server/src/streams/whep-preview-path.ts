/**
 * Single source of truth for WHEP-preview path naming — used by the preview
 * manager (publish target), publish-auth-sync (anonymous allow-list), the
 * DTO mapping (`whepPreviewPath`) and create-validation (collision guard).
 * The `-` suffix separator is legal under `PATH_RE` (`[a-zA-Z0-9_-]`).
 */
export const WHEP_PREVIEW_SUFFIX = '-preview';

export function previewPathFor(path: string): string {
  return `${path}${WHEP_PREVIEW_SUFFIX}`;
}

export function isPreviewPath(name: string): boolean {
  return name.endsWith(WHEP_PREVIEW_SUFFIX);
}
