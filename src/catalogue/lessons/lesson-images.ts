import type { JSONContent } from '@tiptap/core';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Ids of the images inserted in a lesson. An image node stores the id of the
// image row, never a URL: { type: 'image', attrs: { imageId, alt } }.
// The tree is walked with a stack rather than recursion, so that a deeply
// nested document cannot overflow the call stack.
export function collectImageIds(document: JSONContent): string[] {
  const ids = new Set<string>();
  const stack: JSONContent[] = [document];
  while (stack.length > 0) {
    const node = stack.pop()!;
    const imageId: unknown = node.attrs?.imageId;
    if (
      node.type === 'image' &&
      typeof imageId === 'string' &&
      UUID_PATTERN.test(imageId)
    ) {
      ids.add(imageId.toLowerCase());
    }
    if (Array.isArray(node.content)) stack.push(...node.content);
  }
  return [...ids];
}
