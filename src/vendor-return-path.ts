/** Accept only an internal auction path with one ID and an optional invitation key. */
export function vendorReturnPath(input: unknown): string | undefined {
  if (typeof input !== 'string' || input.length > 2048) return;
  const match = /^\/(live-auction|auction)\/([^/?#\\]+)(?:\?key=([A-Za-z0-9_-]+))?$/.exec(input);
  if (!match || match[0] !== input) return;
  try {
    const id = decodeURIComponent(match[2]);
    if (id === '.' || id === '..' || /[/\\?#\p{Cc}]/u.test(id)) return;
    return `/${match[1]}/${encodeURIComponent(id)}${match[3] ? '?key='+match[3] : ''}`;
  } catch {
    return undefined;
  }
}
