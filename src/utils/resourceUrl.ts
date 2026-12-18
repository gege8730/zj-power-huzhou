export function toStaticResourceUrl(url?: string | null): string {
  const value = String(url || '').trim()
  if (!value) return ''

  try {
    const parsed = new URL(value, window.location.href)
    if (parsed.hostname === 'smart.zj121.com' && parsed.pathname.startsWith('/static/')) {
      return `/smart-static${parsed.pathname}${parsed.search}${parsed.hash}`
    }
  } catch {
    return value
  }

  return value
}
