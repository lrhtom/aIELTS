// Render only the scorecard. The full transcript stays in the text export.
export function reportImage(title: string, sections: { heading: string; lines: string[] }[]) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  canvas.width = 1024;
  const rows: { heading: boolean; text: string }[] = [];
  for (const section of sections) {
    rows.push({ heading: true, text: section.heading });
    for (const line of section.lines) {
      // Bound layout work and the image height even for unusually long model feedback.
      const chars = Array.from(line.slice(0, 400).replace(/\s+/g, ' '));
      let row = '';
      ctx.font = '24px sans-serif';
      for (const ch of chars) {
        if (ctx.measureText(row + ch).width > 896) {
          rows.push({ heading: false, text: row });
          row = '';
        }
        row += ch;
      }
      rows.push({ heading: false, text: row + (line.length > 400 ? '…' : '') });
    }
  }
  canvas.height = 168 + rows.reduce((h, r) => h + (r.heading ? 66 : 39), 0);
  ctx.fillStyle = '#f4f7fb';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#153761';
  ctx.fillRect(0, 0, canvas.width, 112);
  ctx.font = 'bold 36px sans-serif';
  ctx.fillStyle = 'white';
  ctx.fillText(title, 56, 70, 912);
  let y = 120;
  for (const row of rows) {
    y += row.heading ? 66 : 39;
    ctx.font = row.heading ? 'bold 28px sans-serif' : '24px sans-serif';
    ctx.fillStyle = row.heading ? '#125ab6' : '#173451';
    ctx.fillText(row.text, 56, y, 912);
  }
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG unavailable'))), 'image/png'),
  );
}

export function downloadReport(blob: Blob, name: string) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = name;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function copyReport(image: Promise<Blob>) {
  // Start the clipboard write within the click gesture even on browsers that
  // discard user activation during asynchronous image encoding.
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    await image;
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
    return true;
  } catch {
    await image;
    return false;
  }
}
