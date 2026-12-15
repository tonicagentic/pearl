// Keep only literal lexemes. Punctuation and tsquery operators supplied by
// the caller never control the search expression.
const filler = new Set(`
  about again all also and any are before between can chat chats choose chose could did discuss discussed
  does earlier find for from had have help how last look may mentioned message messages
  more our past please previous previously project recall remember said say search show some
  talk talked tell that the then there this those through told was we were what when
  until where which who why will with would you your
`.trim().split(/\s+/));

const months = "january february march april may june july august september october november december".split(" ");
const calendar = new RegExp(
  `\\b(?:(${months.join("|")})\\s+)?((?:19|20)\\d\\d)(?:-(\\d\\d)(?:-(\\d\\d))?)?\\b`, "g",
);

function period(match: RegExpMatchArray) {
  const [, name, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = name ? months.indexOf(name) : Number(monthText ?? 1) - 1;
  const day = Number(dayText ?? 1);
  const start = new Date(Date.UTC(year, month, day));
  if (start.getUTCFullYear() !== year || start.getUTCMonth() !== month || start.getUTCDate() !== day) return null;
  const end = dayText ? new Date(Date.UTC(year, month, day + 1))
    : new Date(Date.UTC(year, month + (name || monthText ? 1 : 12)));
  return { start, end };
}

// Interpret unambiguous calendar filters in UTC. Never substitute chat.updated_at
// for the original date (a rename or new turn would move every prior match).
export function chatRecallQuery(input: string, now = new Date()) {
  const original = input.slice(0, 2048);
  let text = original.toLowerCase();
  let range: { start: Date; end: Date } | null = null;
  const [first, last] = text.matchAll(calendar);
  const relative = text.match(/\b(?:last|this) (week|month|year)\b/);
  if (first) {
    range = period(first);
    if (!range) return null;
    if (last && /^\s*(to|through|until|and|[-–—])\s*$/.test(text.slice(first.index + first[0].length, last.index))) {
      const until = period(last);
      if (!until || until.end <= range.start) return null;
      range.end = until.end;
      text = text.replace(last[0], " ");
    }
    text = text.replace(first[0], " ");
  } else if (relative) {
    const offset = relative[0].startsWith("last") ? 1 : 0;
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    if (relative[1] === "week") {
      const start = new Date(Date.UTC(year, month, now.getUTCDate() - (now.getUTCDay() + 6) % 7 - offset * 7));
      range = { start, end: new Date(start.getTime() + 7 * 86400_000) };
    } else {
      const size = relative[1] === "year" ? 12 : 1;
      const start = (size === 12 ? 0 : month) - size * offset;
      range = { start: new Date(Date.UTC(year, start)), end: new Date(Date.UTC(year, start + size)) };
    }
    text = text.replace(relative[0], " ");
  }
  const terms = [...new Set(text.match(/[\p{L}\p{N}]+/gu))]
    .filter(term => term.length >= 3 && term.length <= 48 && !filler.has(term))
    .slice(0, 12);
  if (!terms.length) return null;
  // Prefer a named subject to generic overlap ("Maple exports" must not
  // retrieve "Juniper exports"). Initial capitals alone aren't an entity.
  const entity = [...original.matchAll(/\b\p{Lu}[\p{L}\p{N}]+/gu)]
    .find(match => match.index > 0 && terms.includes(match[0].toLowerCase()))?.[0].toLowerCase();
  return { terms, range, entity };
}
