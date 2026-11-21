/** 雷电落点悬浮框内容：省级 / 地市 / 区县 / 经纬度 / 时间 */
export function getLightningTooltipHtml(feature: any) {
  const rows = [
    ['省', feature.get('province')],
    ['市', feature.get('city')],
    ['区（县）', feature.get('county')],
    ['经度', feature.get('lon')],
    ['纬度', feature.get('lat')],
    ['时间', feature.get('datetime')],
  ]

  return rows
    .map(([label, value]) => (
      `<div><span style="color:#fff45c;font-weight:700;">${escapeHtml(label)}：</span>${escapeHtml(value || '-')}</div>`
    ))
    .join('')
}

function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
