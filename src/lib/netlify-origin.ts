/** Resolve the project's own provider-issued deploy origin; never use request Host. */
export function netlifyOrigin(deployUrl?: string, primaryUrl?: string): string | null {
  if (!primaryUrl) return null;
  try {
    const primary = new URL(primaryUrl);
    if (primary.protocol !== 'https:' || primary.username || primary.password || primary.port) return null;
    if (!deployUrl) return primary.origin;
    const deploy = new URL(deployUrl);
    // The provider gives an immutable deploy ID subdomain on this project's Netlify site.
    if (deploy.protocol !== 'https:' || deploy.username || deploy.password || deploy.port ||
        !/^[a-f0-9]{24}--caldun\.netlify\.app$/.test(deploy.hostname)) return null;
    return deploy.origin;
  } catch { return null; }
}
