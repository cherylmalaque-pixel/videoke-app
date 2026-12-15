const LINE_TIMESTAMP = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const INLINE_TIMESTAMP = /<(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?>/g;

function timestampToMs(minutes, seconds, fraction) {
  const secondValue = Number(seconds);
  if (secondValue >= 60) return null;
  const fractionMs = fraction ? Number(fraction.padEnd(3, "0").slice(0, 3)) : 0;
  return Number(minutes) * 60000 + secondValue * 1000 + fractionMs;
}

function parseLrc(source) {
  const lines = [];
  const metadata = {};
  let embeddedOffsetMs = 0;
  const normalizedSource = source.replace(/^\uFEFF/, "");
  const offsetMatch = normalizedSource.match(/^\s*\[offset:\s*(-?\d+)\s*\]/im);
  if (offsetMatch) embeddedOffsetMs = Number(offsetMatch[1]);

  for (const rawLine of normalizedSource.split(/\r?\n/)) {
    const metadataMatch = rawLine.match(/^\s*\[(ti|ar):([^\]]*)\]/i);
    if (metadataMatch) metadata[metadataMatch[1].toLowerCase()] = metadataMatch[2].trim();

    const stamps = [...rawLine.matchAll(LINE_TIMESTAMP)];
    if (stamps.length === 0) continue;

    const lastStamp = stamps[stamps.length - 1];
    const content = rawLine.slice(lastStamp.index + lastStamp[0].length).trim();
    const inlineStamps = [...content.matchAll(INLINE_TIMESTAMP)];
    let text = content;
    let words = [];

    if (inlineStamps.length > 0) {
      words = [];
      let cursor = 0;
      let activeTime = null;
      let accumulated = "";
      for (const stamp of inlineStamps) {
        accumulated += content.slice(cursor, stamp.index);
        if (accumulated) {
          words.push({ text: accumulated, timeMs: activeTime });
          accumulated = "";
        }
        activeTime = timestampToMs(stamp[1], stamp[2], stamp[3]);
        cursor = stamp.index + stamp[0].length;
      }
      accumulated += content.slice(cursor);
      if (accumulated) words.push({ text: accumulated, timeMs: activeTime });
      text = words.map((word) => word.text).join("").trim();
      words = words.filter((word) => word.timeMs !== null && word.timeMs !== undefined);
    }

    for (const stamp of stamps) {
      const timeMs = timestampToMs(stamp[1], stamp[2], stamp[3]);
      if (timeMs !== null && text) lines.push({ timeMs, text, words });
    }
  }

  lines.sort((a, b) => a.timeMs - b.timeMs);
  return {
    lines,
    embeddedOffsetMs,
    title: metadata.ti || "",
    artist: metadata.ar || "",
  };
}

export { parseLrc };
