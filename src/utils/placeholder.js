function svg(label, color, width, height) {
  const text = String(label || '').replace(/[<>&]/g, '')
  const markup = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
    '<rect width="100%" height="100%" fill="' + color + '"/>' +
    '<text x="50%" y="50%" fill="#ffffff" font-family="sans-serif" font-size="' +
    Math.round(Math.min(width, height) / 4) + '" text-anchor="middle" dominant-baseline="middle">' +
    text + '</text></svg>'
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup)
}

export const avatarPlaceholder = svg('C', '#64748b', 96, 96)
export const imagePlaceholder = svg('图片', '#94a3b8', 600, 400)
