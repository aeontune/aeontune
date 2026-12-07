export function buildVersion(version: string, preview: boolean, sha: string): string {
  const label = 'v' + version;
  if (!preview) return label;
  if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error('PR preview requires a full commit SHA');
  return label + '-' + sha.slice(0, 6).toLowerCase();
}
