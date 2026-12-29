// ARPAbet IDs from the English HuBERT phoneme CTC vocabulary.
// IDs 39-42 are special tokens (unknown, blank, start and end).
const phones = 'AA AE AH AO AW AY B CH D DH EH ER EY F G HH IH IY JH K L M N NG OW OY P R S SH T TH UH UW V W Y Z ZH'.split(' ');

export function referencePhones(transcript: string, dictionary: string) {
  const words = transcript.toLowerCase().replaceAll('’', "'").match(/[a-z]+(?:'[a-z]+)*/g) ?? [];
  const needed = new Set(words);
  const entries = new Map<string,number[]>();
  for (const row of dictionary.split('\n')) {
    const word = row.slice(0, row.indexOf(' '));
    if (!needed.has(word)) continue;
    const ids = row.split('#')[0]!.trim().split(/\s+/).slice(1).map(p => phones.indexOf(p.replace(/[012]$/, '')));
    if (ids.length && !ids.includes(-1)) entries.set(word, ids);
  }
  const known = words.filter(w => entries.has(w));
  if (!known.length || known.length < words.length * 0.7) throw new Error('Insufficient English reference');
  return known.flatMap(w => entries.get(w)!);
}

export function decodePhones(logits: Float32Array, width: number) {
  if (width !== 43) throw new Error('Unsupported vocabulary');
  const ids: number[] = [];
  let last = -1;
  for (let offset = 0; offset < logits.length; offset += width) {
    let best = 0;
    for (let i = 1; i < width; i++) {
      if (logits[offset + i]! > logits[offset + best]!) best = i;
    }
    if (best !== last && best < phones.length) ids.push(best);
    last = best;
  }
  return ids;
}

// Estimate phone error rate and reference coverage with a rolling edit matrix.
// Fluency is a pause estimate, not an IELTS band or a measure of grammar.
export function comparePhones(reference: number[], spoken: number[], samples: Float32Array) {
  if (spoken.length < 2 || reference.length < 2 || reference.length > 6000) throw new Error('Insufficient speech');
  let previous = Array.from({length: spoken.length + 1}, (_, n) => n);
  let missing = previous.map(() => 0);
  for (const [i, target] of reference.entries()) {
    const row = [i + 1];
    const deletions = [i + 1];
    for (const [j, actual] of spoken.entries()) {
      const replace = previous[j]! + Number(target !== actual);
      const drop = previous[j + 1]! + 1;
      const insert = row[j]! + 1;
      const cost = Math.min(replace, drop, insert);
      row.push(cost);
      deletions.push(cost === replace ? missing[j]! : cost === drop ? missing[j + 1]! + 1 : deletions[j]!);
    }
    previous = row;
    missing = deletions;
  }
  const energies: number[] = [];
  let peak = 0;
  for (let i = 0; i < samples.length; i += 320) {
    let sum = 0;
    for (const x of samples.subarray(i, i + 320)) sum += x * x;
    peak = Math.max(peak, sum);
    energies.push(sum);
  }
  const voiced = energies.flatMap((energy,i) => energy > peak * 0.003 ? [i] : []);
  if (voiced.length < 6) throw new Error('Recording too quiet');
  let paused = 0;
  for (let i = 1; i < voiced.length; i++) {
    const gap = voiced[i]! - voiced[i-1]! - 1;
    if (gap >= 25) paused += gap;
  }
  const fluency = Math.round(100 * (1 - paused / (voiced.at(-1)! - voiced[0]! + 1)));
  const accuracy = Math.round(100 * Math.max(0, 1 - previous.at(-1)! / reference.length));
  const completeness = Math.round(100 * (1 - missing.at(-1)! / reference.length));
  return { accuracy, completeness, fluency, pronunciation: Math.round(accuracy * 0.8 + fluency * 0.2) };
}
