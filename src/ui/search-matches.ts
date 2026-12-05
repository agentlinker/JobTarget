// Match SQLite's ASCII case folding and keep offsets in the original string.
const fold = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());

export function* matchOffsets(text: string, query: string) {
  if (!query.length) return;
  const source = fold(text), needle = fold(query);
  for (let index = source.indexOf(needle); index !== -1; index = source.indexOf(needle, index + needle.length)) {
    yield index;
  }
}
