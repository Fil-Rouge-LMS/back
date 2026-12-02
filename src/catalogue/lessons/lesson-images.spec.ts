import { collectImageIds } from './lesson-images.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('collectImageIds', () => {
  it('finds the image nodes at any depth, once each', () => {
    const ids = collectImageIds({
      type: 'doc',
      content: [
        { type: 'image', attrs: { imageId: A, alt: 'a' } },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'image', attrs: { imageId: B } }],
            },
          ],
        },
        { type: 'image', attrs: { imageId: A.toUpperCase() } },
      ],
    });

    expect(ids.sort()).toEqual([A, B]);
  });

  it('ignores other nodes and invalid ids', () => {
    expect(
      collectImageIds({
        type: 'doc',
        content: [
          { type: 'paragraph', attrs: { imageId: A } },
          { type: 'image', attrs: { imageId: 'not-a-uuid' } },
          { type: 'image', attrs: { src: 'https://example.com/a.png' } },
          { type: 'image' },
        ],
      }),
    ).toEqual([]);
  });

  it('handles a deeply nested document without overflowing', () => {
    let node: { type: string; content?: object[]; attrs?: object } = {
      type: 'image',
      attrs: { imageId: A },
    };
    for (let i = 0; i < 100_000; i++) {
      node = { type: 'blockquote', content: [node] };
    }

    expect(collectImageIds({ type: 'doc', content: [node] })).toEqual([A]);
  });
});
