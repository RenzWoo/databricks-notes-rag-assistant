export function chunkText(text: string, maxLen = 1000): string[] {
  const paragraphs = text
    .split(/\n\n+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);

  const pieces: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= maxLen) {
      pieces.push(paragraph);
      continue;
    }
    for (let offset = 0; offset < paragraph.length; offset += maxLen) {
      pieces.push(paragraph.slice(offset, offset + maxLen));
    }
  }

  const chunks: string[] = [];
  for (const piece of pieces) {
    const previous = chunks[chunks.length - 1];
    if (previous !== undefined && previous.length + 2 + piece.length <= maxLen) {
      chunks[chunks.length - 1] = `${previous}\n\n${piece}`;
    } else {
      chunks.push(piece);
    }
  }

  return chunks;
}
