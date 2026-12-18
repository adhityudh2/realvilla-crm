/**
 * Instagram and Facebook through Meta's Graph API, with the page access token the admin saved in Settings,
 * Integrations. Meta fetches each picture itself from the short-lived public address the CRM gives it.
 */

const GRAPH = 'https://graph.facebook.com/v22.0';

export interface PublishInput {
  /** Public addresses of the pictures, in order (more than one makes a carousel). */
  imageUrls: string[];
  caption: string;
  /** Publish as a story (Instagram story, or Facebook page story). */
  story?: boolean;
}

export interface Published {
  id: string;
  permalink: string | null;
}

export interface MetaClient {
  publishFacebook(input: PublishInput): Promise<Published>;
  publishInstagram(input: PublishInput): Promise<Published>;
}

/** Meta refused the call; the message is Meta's own, safe to show. */
export class MetaError extends Error {}

interface MetaConfig {
  pageId: string;
  instagramAccountId: string;
}

export class GraphMetaClient implements MetaClient {
  constructor(
    private readonly config: MetaConfig,
    private readonly token: string,
    private readonly wait = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  private async call<T>(method: 'GET' | 'POST', path: string, params: Record<string, string> = {}): Promise<T> {
    const body = new URLSearchParams({ ...params, access_token: this.token });
    const url = method === 'GET' ? `${GRAPH}/${path}?${body}` : `${GRAPH}/${path}`;
    const res = await fetch(url, { method, ...(method === 'POST' ? { body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } } : {}), signal: AbortSignal.timeout(60_000) });
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } } & T;
    if (!res.ok || json.error) {
      const e = json.error;
      throw new MetaError(e?.message ? `${e.message}${e.code ? ` (code ${e.code})` : ''}`.slice(0, 500) : `Meta answered ${res.status}`);
    }
    return json;
  }

  async publishFacebook({ imageUrls, caption, story }: PublishInput): Promise<Published> {
    const page = this.config.pageId;
    let postId: string;
    if (story) {
      // A page story: the picture is uploaded unpublished, then posted as a story. Stories take no caption.
      const photo = (await this.call<{ id: string }>('POST', `${page}/photos`, { url: imageUrls[0], published: 'false' })).id;
      const r = await this.call<{ success?: boolean; post_id?: string }>('POST', `${page}/photo_stories`, { photo_id: photo });
      if (!r.post_id) throw new MetaError('Facebook did not confirm the story.');
      // Stories have no lasting page address, so none is shown.
      return { id: r.post_id, permalink: null };
    } else if (imageUrls.length === 1) {
      const r = await this.call<{ id: string; post_id?: string }>('POST', `${page}/photos`, { url: imageUrls[0], message: caption });
      postId = r.post_id ?? r.id;
    } else {
      const ids: string[] = [];
      for (const url of imageUrls) ids.push((await this.call<{ id: string }>('POST', `${page}/photos`, { url, published: 'false' })).id);
      const r = await this.call<{ id: string }>('POST', `${page}/feed`, { message: caption, attached_media: JSON.stringify(ids.map((media_fbid) => ({ media_fbid }))) });
      postId = r.id;
    }
    const link = await this.call<{ permalink_url?: string }>('GET', postId, { fields: 'permalink_url' }).catch(() => ({ permalink_url: undefined }));
    return { id: postId, permalink: link.permalink_url ?? null };
  }

  /** Instagram builds a container for each picture, then publishes it once Meta has fetched the pictures. */
  private async ready(containerId: string) {
    for (let i = 0; i < 15; i++) {
      const s = await this.call<{ status_code?: string }>('GET', containerId, { fields: 'status_code' });
      if (s.status_code === 'FINISHED' || !s.status_code) return;
      if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new MetaError(`Instagram could not use the picture (${s.status_code}).`);
      await this.wait(2000);
    }
    throw new MetaError('Instagram took too long to take the pictures.');
  }

  async publishInstagram({ imageUrls, caption, story }: PublishInput): Promise<Published> {
    const ig = this.config.instagramAccountId;
    let container: string;
    if (story) {
      container = (await this.call<{ id: string }>('POST', `${ig}/media`, { image_url: imageUrls[0], media_type: 'STORIES' })).id;
    } else if (imageUrls.length === 1) {
      container = (await this.call<{ id: string }>('POST', `${ig}/media`, { image_url: imageUrls[0], caption })).id;
    } else {
      const children: string[] = [];
      for (const url of imageUrls.slice(0, 10)) {
        const id = (await this.call<{ id: string }>('POST', `${ig}/media`, { image_url: url, is_carousel_item: 'true' })).id;
        await this.ready(id);
        children.push(id);
      }
      container = (await this.call<{ id: string }>('POST', `${ig}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption })).id;
    }
    await this.ready(container);
    const { id } = await this.call<{ id: string }>('POST', `${ig}/media_publish`, { creation_id: container });
    const link = await this.call<{ permalink?: string }>('GET', id, { fields: 'permalink' }).catch(() => ({ permalink: undefined }));
    return { id, permalink: link.permalink ?? null };
  }
}

export function makeMetaClient(config: Record<string, string | string[]>, secrets: Record<string, string>): MetaClient {
  return new GraphMetaClient({ pageId: String(config.pageId ?? ''), instagramAccountId: String(config.instagramAccountId ?? '') }, secrets.pageAccessToken ?? '');
}
