import { GraphMetaClient } from './meta.client';

describe('GraphMetaClient Facebook story', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('uploads the picture unpublished, then posts it as a page story', async () => {
    const calls: { url: string; body: string }[] = [];
    global.fetch = jest.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), body: String(init?.body ?? '') });
      const json = String(url).endsWith('/photos') ? { id: 'photo1' } : { success: true, post_id: 'story1' };
      return new Response(JSON.stringify(json), { status: 200 });
    }) as any;
    const done = await new GraphMetaClient({ pageId: 'p1', instagramAccountId: 'ig1' }, 'tok').publishFacebook({ imageUrls: ['https://x/a.jpg'], caption: '', story: true });
    expect(done).toEqual({ id: 'story1', permalink: null });
    expect(calls.map((c) => c.url.replace('https://graph.facebook.com/v22.0/', ''))).toEqual(['p1/photos', 'p1/photo_stories']);
    expect(new URLSearchParams(calls[0].body).get('published')).toBe('false');
    expect(new URLSearchParams(calls[1].body).get('photo_id')).toBe('photo1');
  });
});
