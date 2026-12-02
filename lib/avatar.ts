const DEFAULT_AVATAR_HOSTS = ['fabxmporizzqflnftavs.supabase.co'];

export function avatarHosts(value = process.env.NEXT_PUBLIC_AVATAR_HOSTS): ReadonlySet<string> {
  const hosts = (value ?? '').split(',').map(host => host.trim().toLowerCase())
    .filter(host => /^[a-z0-9.-]+$/.test(host));
  return new Set(hosts.length ? hosts : DEFAULT_AVATAR_HOSTS);
}

export function safeImageUrl(value?: string | null, allowedHosts = avatarHosts()): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && (!url.port || url.port === '443') && !url.username && !url.password
      && allowedHosts.has(url.hostname.toLowerCase())) return url.href;
  } catch { /* Invalid or unapproved archive URLs use initials instead. */ }
}
