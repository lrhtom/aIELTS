export function distribution(values: unknown[]) {
  const counts = [0, 0, 0, 0, 0];
  let sum = 0,
    total = 0;
  for (const value of values) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5) continue;
    counts[value - 1] = counts[value - 1]! + 1;
    total++;
    sum += value;
  }
  return { counts, total, mean: total ? (sum / total).toFixed(1) : '—' };
}

// Wrap by rendered width so mixed CJK and English answers stay inside the image.
export function wrapReport(lines: string[], width: (text: string) => number, max = 860) {
  const output: string[] = [];
  for (const paragraph of lines) {
    for (const line of paragraph
      .replace(/\r\n?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .split('\n')) {
      let current = '';
      for (const char of line) {
        if (current && width(current + char) > max) {
          output.push(current);
          current = '';
        }
        current += char;
      }
      output.push(current);
    }
    output.push('');
  }
  return output;
}
export async function exportReport(lines: string[], copy: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error();
  ctx.font = '22px sans-serif';
  const text = wrapReport(lines, (s) => ctx.measureText(s).width);
  // Bound canvas area on mobile. Long reports download as numbered pages.
  const size = 190;
  if (copy && text.length > size) throw Error();
  for (let start = 0; start < text.length; start += size) {
    const page = text.slice(start, start + size);
    canvas.height = 100 + page.length * 34;
    ctx.fillStyle = '#f7faff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = '22px sans-serif';
    ctx.fillStyle = '#2353a6';
    ctx.fillText('aIELTS    /    ' + (1 + start / size) + ' · ' + Math.ceil(text.length / size), 50, 48);
    ctx.fillStyle = '#17263d';
    page.forEach((line, i) => ctx.fillText(line, 50, 94 + i * 34));
    const image = new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject()), 'image/png'),
    );
    if (copy) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
      return;
    }
    const href = URL.createObjectURL(await image);
    const link = document.createElement('a');
    link.href = href;
    link.download = 'survey-' + (1 + start / size) + '.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
}
