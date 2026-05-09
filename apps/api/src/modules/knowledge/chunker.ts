export function chunkText(text: string, size = 800, overlap = 100): string[] {
  const cleaned = text.replace(/\r/g, '').trim();
  if (!cleaned) return [];
  if (cleaned.length <= size) return [cleaned];

  const sections = splitBySemanticBoundary(cleaned);
  const chunks: string[] = [];
  let current = '';

  for (const section of sections) {
    if (section.length > size) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      chunks.push(...splitLongSection(section, size, overlap));
      continue;
    }

    const next = current ? `${current}\n\n${section}` : section;
    if (next.length <= size) {
      current = next;
      continue;
    }

    if (current) chunks.push(current);
    current = withOverlap(chunks[chunks.length - 1], overlap, section);
  }

  if (current) chunks.push(current);
  return chunks.map((chunk) => chunk.trim()).filter(Boolean);
}

function splitBySemanticBoundary(text: string): string[] {
  const blocks = text
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (blocks.length > 1) return blocks;
  return text
    .split(/(?<=[。！？.!?])\s+/)
    .map((block) => block.trim())
    .filter(Boolean);
}

function splitLongSection(section: string, size: number, overlap: number): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < section.length) {
    const end = Math.min(start + size, section.length);
    chunks.push(section.slice(start, end));
    if (end === section.length) break;
    start = Math.max(0, end - overlap);
  }
  return chunks;
}

function withOverlap(previous: string | undefined, overlap: number, section: string) {
  if (!previous || overlap <= 0) return section;
  return `${previous.slice(Math.max(0, previous.length - overlap))}\n\n${section}`;
}

export function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(',')}]`;
}
