import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { NOTIFICATION_GROUPS } from '@realvilla/shared';
import { CameraIcon, LaptopIcon, LogOutIcon, MailIcon, MonitorIcon, MoonIcon, SmartphoneIcon, SunIcon, Trash2Icon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { ME_KEY, useSession } from '../../auth';
import { SelectField } from '../../components/select-field';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '../../components/ui/field';
import { Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group';
import { useI18n } from '../../i18n';
import { useTheme, type ThemeMode } from '../../theme';
import type { Locale } from '../../types';
import { cn } from '../../lib/utils';
import { Avatar, ErrorAlert, Modal, useToast } from '../../ui';

/** Makes a square, small picture from the chosen photo, so uploads stay light and every avatar looks the same. */
async function squarePhoto(file: File, size = 320): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('bad image'));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no blob'))), 'image/jpeg', 0.88));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function PhotoRow() {
  const { me, refresh } = useSession();
  const { tx } = useI18n();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const name = `${me!.user.firstName} ${me!.user.lastName}`.trim();
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', await squarePhoto(file), 'photo.jpg');
      return api.post('/me/avatar', form);
    },
    onSuccess: async () => {
      await refresh();
      toast(tx('Photo updated', 'Foto actualizada'));
    },
  });
  const remove = useMutation({
    mutationFn: () => api.del('/me/avatar'),
    onSuccess: async () => {
      await refresh();
      toast(tx('Photo removed', 'Foto eliminada'));
    },
  });
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar name={name} color={me!.user.avatarColor} src={me!.user.avatarUrl} size={72} />
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()} disabled={upload.isPending}>
            <CameraIcon />
            {me!.user.avatarUrl ? tx('Change photo', 'Cambiar foto') : tx('Add a photo', 'Añadir foto')}
          </Button>
          {me!.user.avatarUrl && (
            <Button type="button" variant="ghost" size="sm" onClick={() => remove.mutate()} disabled={remove.isPending}>
              <Trash2Icon />
              {tx('Remove', 'Quitar')}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {tx('Your colleagues see it next to your name. JPG, PNG or WebP; we crop it to a square.', 'Tus compañeros la ven junto a tu nombre. JPG, PNG o WebP; la recortamos en cuadrado.')}
        </p>
        <ErrorAlert error={upload.error ?? remove.error} />
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload.mutate(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}

function ProfileCard() {
  const { me, refresh } = useSession();
  const { tx } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({ firstName: me!.user.firstName, lastName: me!.user.lastName, phone: me!.user.phone, locale: me!.user.locale });
  const save = useMutation({
    mutationFn: () => api.patch('/me', form),
    onSuccess: async () => {
      await refresh();
      toast(tx('Profile saved', 'Perfil guardado'));
    },
  });
  const changed =
    form.firstName !== me!.user.firstName || form.lastName !== me!.user.lastName || form.phone !== me!.user.phone || form.locale !== me!.user.locale;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{tx('Your profile', 'Tu perfil')}</CardTitle>
        <CardDescription>{me!.user.email}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-6" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
          <PhotoRow />
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="pf-first">{tx('First name', 'Nombre')}</FieldLabel>
              <Input id="pf-first" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="pf-last">{tx('Last name', 'Apellidos')}</FieldLabel>
              <Input id="pf-last" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="pf-phone">{tx('Phone', 'Teléfono')}</FieldLabel>
              <Input id="pf-phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <FieldDescription>{tx('Used on brochures and in WhatsApp messages you send.', 'Se usa en los folletos y en los WhatsApp que envías.')}</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="pf-locale">{tx('Language', 'Idioma')}</FieldLabel>
              <SelectField
                id="pf-locale"
                value={form.locale}
                onChange={(v) => setForm({ ...form, locale: v as Locale })}
                options={[
                  { value: 'es', label: 'Español' },
                  { value: 'en', label: 'English' },
                ]}
              />
              <FieldDescription>{tx('Also the language of your notifications.', 'También el idioma de tus notificaciones.')}</FieldDescription>
            </Field>
          </FieldGroup>
          <ErrorAlert error={save.error} />
          <div>
            <Button disabled={save.isPending || !changed}>{tx('Save changes', 'Guardar cambios')}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function AppearanceCard() {
  const { tx } = useI18n();
  const { mode, setMode } = useTheme();
  const options: { value: ThemeMode; icon: typeof SunIcon; label: string }[] = [
    { value: 'light', icon: SunIcon, label: tx('Light', 'Claro') },
    { value: 'dark', icon: MoonIcon, label: tx('Dark', 'Oscuro') },
    { value: 'system', icon: MonitorIcon, label: tx('Like the device', 'Como el dispositivo') },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{tx('Appearance', 'Apariencia')}</CardTitle>
        <CardDescription>{tx('Saved on this device only.', 'Se guarda solo en este dispositivo.')}</CardDescription>
      </CardHeader>
      <CardContent>
        <ToggleGroup type="single" variant="outline" value={mode} onValueChange={(v) => v && setMode(v as ThemeMode)} aria-label={tx('Theme', 'Tema')}>
          {options.map((o) => (
            <ToggleGroupItem key={o.value} value={o.value} className="px-3">
              <o.icon />
              {o.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </CardContent>
    </Card>
  );
}

function NotificationsCard() {
  const { me, refresh } = useSession();
  const { tx, pick } = useI18n();
  const [muted, setMuted] = useState<string[]>(me!.user.mutedNotifications ?? []);
  const save = useMutation({
    mutationFn: (next: string[]) => api.patch('/me', { mutedNotifications: next }),
    onSuccess: () => refresh(),
    onError: () => setMuted(me!.user.mutedNotifications ?? []),
  });
  const toggle = (key: string, on: boolean) => {
    const next = on ? muted.filter((k) => k !== key) : [...muted, key];
    setMuted(next);
    save.mutate(next);
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>{tx('Notifications', 'Notificaciones')}</CardTitle>
        <CardDescription>
          {tx(
            'Choose what reaches the bell. Problems that need you, such as a calendar that stopped syncing, always arrive.',
            'Elige qué llega a la campana. Los avisos de problemas, como un calendario que dejó de sincronizar, llegan siempre.',
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col">
        {NOTIFICATION_GROUPS.map((g, i) => {
          const on = !muted.includes(g.key);
          return (
            <label key={g.key} htmlFor={`nt-${g.key}`} className={`flex cursor-pointer items-center justify-between gap-4 py-3 ${i ? 'border-t' : ''}`}>
              <span className="text-sm font-medium">{pick(g.en, g.es)}</span>
              <Switch id={`nt-${g.key}`} checked={on} onCheckedChange={(v) => toggle(g.key, v)} disabled={save.isPending} />
            </label>
          );
        })}
        <ErrorAlert error={save.error} />
      </CardContent>
    </Card>
  );
}

function PasswordCard() {
  const { tx } = useI18n();
  const toast = useToast();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const m = useMutation({
    mutationFn: () => api.post('/auth/password/change', { currentPassword, newPassword }),
    onSuccess: () => {
      setCurrent('');
      setNew('');
      toast(tx('Password changed. Other devices were signed out.', 'Contraseña cambiada. Se cerró la sesión en otros dispositivos.'));
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{tx('Password', 'Contraseña')}</CardTitle>
        <CardDescription>{tx('Changing it signs you out on your other devices.', 'Al cambiarla se cierra la sesión en tus otros dispositivos.')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="pw-current">{tx('Current password', 'Contraseña actual')}</FieldLabel>
              <Input id="pw-current" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="pw-new">{tx('New password', 'Nueva contraseña')}</FieldLabel>
              <Input id="pw-new" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} required minLength={10} />
              <FieldDescription>{tx('At least 10 characters, with letters and numbers.', 'Al menos 10 caracteres, con letras y números.')}</FieldDescription>
            </Field>
          </FieldGroup>
          <ErrorAlert error={m.error} />
          <div>
            <Button variant="outline" disabled={m.isPending || !currentPassword || newPassword.length < 10}>{tx('Change password', 'Cambiar contraseña')}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function TwoFactorCard() {
  const { me, refresh } = useSession();
  const { tx } = useI18n();
  const [mode, setMode] = useState<'email' | 'totp' | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [demoCode, setDemoCode] = useState<string | undefined>();
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [password, setPassword] = useState('');
  const close = () => (setMode(null), setSetup(null), setHint(null), setCode(''));
  const done = async (r: { recoveryCodes: string[] }) => {
    close();
    setCodes(r.recoveryCodes);
    await refresh();
  };
  const startApp = useMutation({ mutationFn: () => api.post<{ secret: string; qrDataUrl: string }>('/auth/two-factor/setup/start'), onSuccess: (r) => (setMode('totp'), setSetup(r)) });
  const startEmail = useMutation({ mutationFn: () => api.post<{ emailHint: string; demoCode?: string }>('/auth/two-factor/email/start'), onSuccess: (r) => (setMode('email'), setHint(r.emailHint), setDemoCode(r.demoCode)) });
  const confirm = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>(mode === 'email' ? '/auth/two-factor/email/confirm' : '/auth/two-factor/setup/confirm', { code }),
    onSuccess: done,
  });
  const disable = useMutation({
    mutationFn: () => api.post('/auth/two-factor/disable', { password }),
    onSuccess: async () => {
      setDisabling(false);
      setPassword('');
      await refresh();
    },
  });
  const on = me!.user.totpEnabled;
  const method = me!.user.twoFactorMethod ?? 'totp';
  const busy = startApp.isPending || startEmail.isPending;
  const methods = [
    { key: 'email' as const, icon: <MailIcon />, title: tx('Code by email', 'Código por email'), text: tx('A 6-digit code to your email at each sign-in. Nothing to install.', 'Un código de 6 dígitos a tu email en cada inicio de sesión. Sin instalar nada.'), go: () => startEmail.mutate() },
    { key: 'totp' as const, icon: <SmartphoneIcon />, title: tx('Authenticator app', 'App de autenticación'), text: tx('Google Authenticator, Microsoft Authenticator or 1Password on your phone.', 'Google Authenticator, Microsoft Authenticator o 1Password en tu móvil.'), go: () => startApp.mutate() },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {tx('Two-step sign-in', 'Verificación en dos pasos')}
          <Badge variant={on ? 'secondary' : 'outline'} className={on ? 'text-success' : 'text-warning'}>{on ? tx('On', 'Activada') : tx('Off', 'Desactivada')}</Badge>
        </CardTitle>
        <CardDescription>{tx('After your password, a 6-digit code proves it is really you.', 'Después de la contraseña, un código de 6 dígitos demuestra que eres tú.')}</CardDescription>
        {on && !me!.role.requireTwoFactor && !mode && (
          <CardAction>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDisabling(true)}>{tx('Turn off', 'Desactivar')}</Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {codes && (
          <div className="flex flex-col gap-3">
            <Alert><AlertDescription>{tx('Save these recovery codes. Each one lets you in once if you cannot get a code. They will not be shown again.', 'Guarda estos códigos de recuperación. Cada uno te deja entrar una vez si no puedes recibir un código. No se volverán a mostrar.')}</AlertDescription></Alert>
            <div className="codes">{codes.map((c) => <span key={c}>{c}</span>)}</div>
            <div><Button size="sm" variant="outline" onClick={() => setCodes(null)}>{tx('I saved them', 'Ya los he guardado')}</Button></div>
          </div>
        )}
        {!mode && (
          <div className="grid gap-2 sm:grid-cols-2">
            {methods.map((m) => {
              const current = on && method === m.key;
              return (
                <div key={m.key} className={cn('flex items-start gap-3 rounded-lg border p-3', current && 'border-primary/40 bg-primary/5')}>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:size-4">{m.icon}</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {m.title}
                      {m.key === 'email' && !current && <Badge variant="outline">{tx('Recommended', 'Recomendado')}</Badge>}
                      {current && <Badge variant="success">{tx('In use', 'En uso')}</Badge>}
                    </span>
                    <span className="text-xs text-muted-foreground">{m.text}</span>
                    {!current && (
                      <Button size="sm" variant={on ? 'outline' : 'default'} className="mt-1 self-start" disabled={busy} onClick={m.go}>
                        {on ? tx('Switch to this', 'Cambiar a este') : tx('Turn on', 'Activar')}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {on && me!.role.requireTwoFactor && !mode && <p className="text-sm text-muted-foreground">{tx('It is required for everyone at the agency, so it stays on. You can still change how you get the code.', 'Es obligatoria para todo el equipo de la agencia, así que se mantiene activada. Puedes cambiar cómo recibes el código.')}</p>}
        <ErrorAlert error={startApp.error ?? startEmail.error} />
        {mode && (
          <form className="flex flex-col items-start gap-4 sm:flex-row" onSubmit={(e) => (e.preventDefault(), confirm.mutate())}>
            {mode === 'totp' && setup && <img className="qr" src={setup.qrDataUrl} alt={tx('QR code', 'Código QR')} />}
            <div className="flex flex-1 flex-col gap-3">
              {mode === 'totp' && setup ? (
                <>
                  <ol className="m-0 list-decimal pl-5 text-sm text-muted-foreground">
                    <li>{tx('Scan the code with Google Authenticator, 1Password or a similar app.', 'Escanea el código con Google Authenticator, 1Password o una app parecida.')}</li>
                    <li>{tx('Type the 6-digit code it shows.', 'Escribe el código de 6 dígitos que aparece.')}</li>
                  </ol>
                  <p className="text-xs text-muted-foreground">{tx('Key', 'Clave')}: <code>{setup.secret}</code></p>
                </>
              ) : (
                <>
                  <p className="m-0 text-sm text-muted-foreground">{tx(`We sent a 6-digit code to ${hint}. Type it here to turn this on.`, `Hemos enviado un código de 6 dígitos a ${hint}. Escríbelo aquí para activarlo.`)}</p>
                  {demoCode && <p className="demo-code m-0">{tx('Demo account: this address gets no mail, so here is the code', 'Cuenta de demo: esta dirección no recibe correo, así que aquí tienes el código')}<strong>{demoCode}</strong></p>}
                </>
              )}
              <Field>
                <FieldLabel htmlFor="tf-code">{tx('6-digit code', 'Código de 6 dígitos')}</FieldLabel>
                <Input id="tf-code" inputMode="numeric" autoComplete="one-time-code" autoFocus className="max-w-40 text-center tracking-[0.3em] tabular-nums" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required />
              </Field>
              <ErrorAlert error={confirm.error} />
              <div className="flex flex-wrap gap-2">
                <Button disabled={confirm.isPending || code.length < 6}>{tx('Confirm', 'Confirmar')}</Button>
                {mode === 'email' && <Button type="button" variant="outline" disabled={startEmail.isPending} onClick={() => startEmail.mutate()}>{tx('Send a new code', 'Enviar otro código')}</Button>}
                <Button type="button" variant="ghost" onClick={close}>{tx('Cancel', 'Cancelar')}</Button>
              </div>
            </div>
          </form>
        )}
      </CardContent>
      {disabling && (
        <Modal
          title={tx('Turn off two-step sign-in', 'Desactivar verificación en dos pasos')}
          onClose={() => setDisabling(false)}
          footer={<Button variant="destructive" onClick={() => disable.mutate()} disabled={disable.isPending || !password}>{tx('Turn off', 'Desactivar')}</Button>}
        >
          <div className="flex flex-col gap-3">
            <Field>
              <FieldLabel htmlFor="tf-pw">{tx('Your password', 'Tu contraseña')}</FieldLabel>
              <Input id="tf-pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
            </Field>
            <ErrorAlert error={disable.error} />
          </div>
        </Modal>
      )}
    </Card>
  );
}

interface SessionRow { id: string; ip: string; userAgent: string; createdAt: string; lastSeenAt: string; current: boolean }

const device = (ua: string) => {
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return { label: [br, os].filter(Boolean).join(' · ') || ua.slice(0, 40) || '—', phone: /iPhone|Android/.test(ua) };
};

function SessionsCard() {
  const { tx, formatDate } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [confirmAll, setConfirmAll] = useState(false);
  const q = useQuery({ queryKey: ['sessions'], queryFn: () => api.get<SessionRow[]>('/auth/sessions') });
  const revoke = useMutation({ mutationFn: (id: string) => api.del(`/auth/sessions/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }) });
  const all = useMutation({
    mutationFn: () => api.post('/auth/logout-all'),
    onSuccess: async () => {
      qc.clear();
      await qc.invalidateQueries({ queryKey: ME_KEY });
      navigate('/login');
    },
  });
  const rows = [...(q.data ?? [])].sort((a, b) => Number(b.current) - Number(a.current));
  return (
    <Card>
      <CardHeader>
        <CardTitle>{tx('Where you are signed in', 'Dónde has iniciado sesión')}</CardTitle>
        <CardDescription>{tx('Sign out a device you no longer use or do not recognise.', 'Cierra la sesión de un dispositivo que ya no usas o no reconoces.')}</CardDescription>
        {rows.length > 1 && (
          <CardAction>
            <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmAll(true)}>
              <LogOutIcon />
              {tx('Sign out everywhere', 'Cerrar en todas partes')}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col">
        {rows.map((s, i) => {
          const d = device(s.userAgent);
          const DeviceIcon = d.phone ? SmartphoneIcon : LaptopIcon;
          return (
            <div key={s.id} className={`flex items-center gap-3 py-3 ${i ? 'border-t' : ''}`}>
              <DeviceIcon className="size-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {d.label}
                  {s.current && <Badge variant="secondary">{tx('This device', 'Este dispositivo')}</Badge>}
                </div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  {s.ip || '—'} · {tx('last active', 'última actividad')} {formatDate(s.lastSeenAt, true)}
                </div>
              </div>
              {!s.current && (
                <Button variant="outline" size="sm" onClick={() => revoke.mutate(s.id)} disabled={revoke.isPending}>
                  {tx('Sign out', 'Cerrar sesión')}
                </Button>
              )}
            </div>
          );
        })}
      </CardContent>
      {confirmAll && (
        <Modal
          title={tx('Sign out everywhere?', '¿Cerrar sesión en todas partes?')}
          onClose={() => setConfirmAll(false)}
          footer={
            <Button variant="destructive" onClick={() => all.mutate()} disabled={all.isPending}>
              {tx('Sign out everywhere', 'Cerrar en todas partes')}
            </Button>
          }
        >
          <p className="text-sm">{tx('This device is signed out too, so you will need to sign in again.', 'También se cierra en este dispositivo, así que tendrás que volver a entrar.')}</p>
        </Modal>
      )}
    </Card>
  );
}

const TABS = [
  { key: 'profile', en: 'Profile', es: 'Perfil' },
  { key: 'notifications', en: 'Notifications', es: 'Notificaciones' },
  { key: 'security', en: 'Security', es: 'Seguridad' },
] as const;

export function ProfilePage() {
  const { tx } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get('tab')) ? params.get('tab')! : 'profile';
  // Calendars moved to My connections; older links still land there.
  if (params.get('tab') === 'calendars' || params.has('calendar')) {
    const next = new URLSearchParams(params);
    next.delete('tab');
    return <Navigate to={`/settings/connections${next.size ? `?${next}` : ''}`} replace />;
  }
  return (
    <Tabs
      value={tab}
      onValueChange={(v) => {
        const next = new URLSearchParams(params);
        if (v === 'profile') next.delete('tab');
        else next.set('tab', v);
        setParams(next, { replace: true });
      }}
      className="gap-4"
    >
      <TabsList>
        {TABS.map((t) => (
          <TabsTrigger key={t.key} value={t.key}>{tx(t.en, t.es)}</TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="profile" className="flex flex-col gap-4">
        <ProfileCard />
        <AppearanceCard />
      </TabsContent>
      <TabsContent value="notifications" className="flex flex-col gap-4">
        <NotificationsCard />
      </TabsContent>
      <TabsContent value="security" className="flex flex-col gap-4">
        <TwoFactorCard />
        <PasswordCard />
        <SessionsCard />
      </TabsContent>
    </Tabs>
  );
}
