function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function buildDocumentHtml(title: string, content: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color: #202735; font: 16px/1.7 Georgia, "Times New Roman", serif; }
    body { max-width: 760px; margin: 64px auto; padding: 0 28px; }
    h1, h2, h3 { font-family: Arial, sans-serif; line-height: 1.25; }
    img { max-width: 100%; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 8px; border: 1px solid #d5d9e0; text-align: left; }
    blockquote { margin-left: 0; padding-left: 16px; border-left: 3px solid #d5d9e0; color: #606a7b; }
    @media print { body { max-width: none; margin: 0; padding: 0; } }
  </style>
</head>
<body>
  <main>
    <h1>${escapeHtml(title)}</h1>
    ${content}
  </main>
</body>
</html>`
}
