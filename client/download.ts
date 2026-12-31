/** Save a file with a name that every system accepts. Returns that name. */
export function download(name: string, extension: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download =
    (name.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'aeontune') + extension;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return anchor.download;
}
