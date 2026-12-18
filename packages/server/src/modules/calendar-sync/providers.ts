/* eslint-disable @typescript-eslint/no-explicit-any */
import type { CalendarProvider } from '@realvilla/shared';

/**
 * Google Calendar and Outlook (Microsoft Graph), behind one small interface. Each person connects their own
 * calendar with OAuth; the CRM keeps only the refresh token, encrypted.
 */

export interface OutEvent {
  title: string;
  description: string;
  location: string;
  start: Date;
  end: Date;
  allDay: boolean;
  /** For all-day events: the days, YYYY-MM-DD, end exclusive. */
  startDate?: string;
  endDate?: string;
}

export interface ExternalEvent {
  id: string;
  deleted: boolean;
  title: string;
  location: string;
  start: Date | null;
  end: Date | null;
  allDay: boolean;
  /** For all-day events, YYYY-MM-DD, end exclusive. */
  startDate?: string;
  endDate?: string;
  private: boolean;
  /** Made by the CRM itself (Google marks its copies). */
  crm?: boolean;
}

export interface Tokens {
  accessToken: string;
  expiresIn: number;
  refreshToken?: string;
}

export interface CalendarClient {
  authUrl(state: string, redirectUri: string): string;
  exchange(code: string, redirectUri: string): Promise<Tokens & { refreshToken: string; email: string }>;
  refresh(refreshToken: string): Promise<Tokens>;
  create(token: string, ev: OutEvent): Promise<string>;
  update(token: string, id: string, ev: OutEvent): Promise<void>;
  remove(token: string, id: string): Promise<void>;
  /** Changes since the cursor, or everything in the window when there is no cursor. */
  changes(token: string, cursor: string | null, window: { from: Date; to: Date }): Promise<{ events: ExternalEvent[]; cursor: string }>;
}

/** The provider says the cursor is too old: start again without one. */
export class CursorExpired extends Error {}
/** The person withdrew access, or the client keys changed: they need to connect again. */
export class AccessRevoked extends Error {}

const MAX_PAGES = 20;

async function readJson(res: Response, what: string): Promise<any> {
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const msg = data?.error_description || data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || `${res.status}`;
    throw new Error(`${what}: ${String(msg).slice(0, 300)}`);
  }
  return data;
}

async function tokenCall(url: string, body: Record<string, string>, what: string): Promise<any> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
  if (res.status === 400 || res.status === 401) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; error_description?: string };
    if (data.error === 'invalid_grant' || data.error === 'unauthorized_client' || data.error === 'invalid_client') throw new AccessRevoked(`${what}: ${data.error_description || data.error}`);
    throw new Error(`${what}: ${data.error_description || data.error || res.status}`);
  }
  return readJson(res, what);
}

// ---------- Google ----------

export class GoogleCalendarClient implements CalendarClient {
  private readonly api = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  constructor(private readonly clientId: string, private readonly clientSecret: string) {}

  authUrl(state: string, redirectUri: string) {
    const q = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email https://www.googleapis.com/auth/calendar.events',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  }

  async exchange(code: string, redirectUri: string) {
    const t = await tokenCall('https://oauth2.googleapis.com/token', { code, client_id: this.clientId, client_secret: this.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }, 'Connecting Google');
    if (!t.refresh_token) throw new Error('Connecting Google: Google gave no lasting access. Remove the CRM from your Google account permissions and connect again.');
    const me = await readJson(await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${t.access_token}` } }), 'Reading the Google account');
    return { accessToken: t.access_token, expiresIn: Number(t.expires_in ?? 3600), refreshToken: t.refresh_token, email: String(me.email ?? '') };
  }

  async refresh(refreshToken: string) {
    const t = await tokenCall('https://oauth2.googleapis.com/token', { refresh_token: refreshToken, client_id: this.clientId, client_secret: this.clientSecret, grant_type: 'refresh_token' }, 'Renewing Google access');
    return { accessToken: t.access_token, expiresIn: Number(t.expires_in ?? 3600), refreshToken: t.refresh_token };
  }

  private body(ev: OutEvent) {
    return {
      summary: ev.title,
      description: ev.description,
      location: ev.location,
      start: ev.allDay ? { date: ev.startDate } : { dateTime: ev.start.toISOString() },
      end: ev.allDay ? { date: ev.endDate } : { dateTime: ev.end.toISOString() },
      extendedProperties: { private: { realvillaCrm: '1' } },
    };
  }

  async create(token: string, ev: OutEvent) {
    const r = await readJson(await fetch(this.api, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(this.body(ev)) }), 'Adding to Google Calendar');
    return String(r.id);
  }

  async update(token: string, id: string, ev: OutEvent) {
    await readJson(
      await fetch(`${this.api}/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(this.body(ev)) }),
      'Changing it in Google Calendar',
    );
  }

  async remove(token: string, id: string) {
    const res = await fetch(`${this.api}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    if (res.ok || res.status === 404 || res.status === 410) return;
    await readJson(res, 'Removing it from Google Calendar');
  }

  async changes(token: string, cursor: string | null, window: { from: Date; to: Date }) {
    const events: ExternalEvent[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = new URLSearchParams({ singleEvents: 'true', maxResults: '250', showDeleted: 'true' });
      if (cursor) q.set('syncToken', cursor);
      else {
        q.set('timeMin', window.from.toISOString());
        q.set('timeMax', window.to.toISOString());
      }
      if (pageToken) q.set('pageToken', pageToken);
      const res = await fetch(`${this.api}?${q}`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.status === 410) throw new CursorExpired('Google asked for a full read');
      const data = await readJson(res, 'Reading Google Calendar');
      for (const it of data.items ?? []) {
        const allDay = !!it.start?.date;
        events.push({
          id: String(it.id),
          deleted: it.status === 'cancelled',
          title: String(it.summary ?? ''),
          location: String(it.location ?? ''),
          start: allDay ? null : it.start?.dateTime ? new Date(it.start.dateTime) : null,
          end: allDay ? null : it.end?.dateTime ? new Date(it.end.dateTime) : null,
          allDay,
          startDate: it.start?.date,
          endDate: it.end?.date,
          private: it.visibility === 'private' || it.visibility === 'confidential',
          crm: it.extendedProperties?.private?.realvillaCrm === '1',
        });
      }
      if (data.nextPageToken) {
        pageToken = data.nextPageToken;
        continue;
      }
      return { events, cursor: String(data.nextSyncToken ?? cursor ?? '') };
    }
    throw new Error('Reading Google Calendar: too many changes at once');
  }
}

// ---------- Outlook (Microsoft Graph) ----------

export class OutlookCalendarClient implements CalendarClient {
  private readonly graph = 'https://graph.microsoft.com/v1.0/me';
  private readonly scope = 'offline_access openid email User.Read Calendars.ReadWrite';
  constructor(private readonly clientId: string, private readonly clientSecret: string, private readonly tenant: string) {}

  private get tokenUrl() {
    return `https://login.microsoftonline.com/${encodeURIComponent(this.tenant || 'common')}/oauth2/v2.0/token`;
  }

  authUrl(state: string, redirectUri: string) {
    const q = new URLSearchParams({ client_id: this.clientId, redirect_uri: redirectUri, response_type: 'code', response_mode: 'query', scope: this.scope, prompt: 'select_account', state });
    return `https://login.microsoftonline.com/${encodeURIComponent(this.tenant || 'common')}/oauth2/v2.0/authorize?${q}`;
  }

  async exchange(code: string, redirectUri: string) {
    const t = await tokenCall(this.tokenUrl, { code, client_id: this.clientId, client_secret: this.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', scope: this.scope }, 'Connecting Outlook');
    if (!t.refresh_token) throw new Error('Connecting Outlook: Microsoft gave no lasting access (offline_access is missing from the app).');
    const me = await readJson(await fetch(`${this.graph}?$select=mail,userPrincipalName`, { headers: { Authorization: `Bearer ${t.access_token}` } }), 'Reading the Microsoft account');
    return { accessToken: t.access_token, expiresIn: Number(t.expires_in ?? 3600), refreshToken: t.refresh_token, email: String(me.mail || me.userPrincipalName || '') };
  }

  async refresh(refreshToken: string) {
    const t = await tokenCall(this.tokenUrl, { refresh_token: refreshToken, client_id: this.clientId, client_secret: this.clientSecret, grant_type: 'refresh_token', scope: this.scope }, 'Renewing Outlook access');
    return { accessToken: t.access_token, expiresIn: Number(t.expires_in ?? 3600), refreshToken: t.refresh_token };
  }

  private body(ev: OutEvent) {
    // All-day events in Graph are midnight to midnight; UTC keeps the date as given.
    return {
      subject: ev.title,
      body: { contentType: 'text', content: ev.description },
      location: { displayName: ev.location },
      isAllDay: ev.allDay,
      start: ev.allDay ? { dateTime: `${ev.startDate}T00:00:00`, timeZone: 'UTC' } : { dateTime: ev.start.toISOString().replace('Z', ''), timeZone: 'UTC' },
      end: ev.allDay ? { dateTime: `${ev.endDate}T00:00:00`, timeZone: 'UTC' } : { dateTime: ev.end.toISOString().replace('Z', ''), timeZone: 'UTC' },
    };
  }

  async create(token: string, ev: OutEvent) {
    const r = await readJson(await fetch(`${this.graph}/events`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(this.body(ev)) }), 'Adding to Outlook');
    return String(r.id);
  }

  async update(token: string, id: string, ev: OutEvent) {
    await readJson(await fetch(`${this.graph}/events/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(this.body(ev)) }), 'Changing it in Outlook');
  }

  async remove(token: string, id: string) {
    const res = await fetch(`${this.graph}/events/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    if (res.ok || res.status === 404) return;
    await readJson(res, 'Removing it from Outlook');
  }

  async changes(token: string, cursor: string | null, window: { from: Date; to: Date }) {
    const events: ExternalEvent[] = [];
    let url: string = cursor ?? `${this.graph}/calendarView/delta?${new URLSearchParams({ startDateTime: window.from.toISOString(), endDateTime: window.to.toISOString() })}`;
    if (!url.startsWith('https://graph.microsoft.com/')) throw new CursorExpired('Unexpected delta address');
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.timezone="UTC", odata.maxpagesize=200' } });
      if (res.status === 410) throw new CursorExpired('Microsoft asked for a full read');
      const data = await readJson(res, 'Reading Outlook');
      for (const it of data.value ?? []) {
        if (it['@removed'] || it.isCancelled) {
          events.push({ id: String(it.id), deleted: true, title: '', location: '', start: null, end: null, allDay: false, private: false });
          continue;
        }
        const allDay = !!it.isAllDay;
        const utc = (v?: { dateTime?: string }) => (v?.dateTime ? new Date(/[zZ]|[+-]\d\d:\d\d$/.test(v.dateTime) ? v.dateTime : `${v.dateTime}Z`) : null);
        const start = utc(it.start);
        const end = utc(it.end);
        events.push({
          id: String(it.id),
          deleted: false,
          title: String(it.subject ?? ''),
          location: String(it.location?.displayName ?? ''),
          start: allDay ? null : start,
          end: allDay ? null : end,
          allDay,
          startDate: allDay ? start?.toISOString().slice(0, 10) : undefined,
          endDate: allDay ? end?.toISOString().slice(0, 10) : undefined,
          private: it.sensitivity === 'private' || it.sensitivity === 'confidential',
        });
      }
      const next = data['@odata.nextLink'];
      if (next) {
        url = String(next);
        if (!url.startsWith('https://graph.microsoft.com/')) throw new Error('Reading Outlook: unexpected next page address');
        continue;
      }
      return { events, cursor: String(data['@odata.deltaLink'] ?? cursor ?? '') };
    }
    throw new Error('Reading Outlook: too many changes at once');
  }
}

export const makeCalendarClient = (provider: CalendarProvider, config: Record<string, unknown>, secrets: Record<string, string>): CalendarClient =>
  provider === 'google'
    ? new GoogleCalendarClient(String(config.clientId ?? ''), secrets.clientSecret ?? '')
    : new OutlookCalendarClient(String(config.clientId ?? ''), secrets.clientSecret ?? '', String(config.tenant ?? '').trim() || 'common');
