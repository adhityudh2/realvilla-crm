import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { ME_KEY, useSession } from '../../auth';
import { useI18n } from '../../i18n';
import type { Locale } from '../../types';
import { ErrorAlert, Field, Modal, useToast } from '../../ui';
import { CalendarCard } from './CalendarCard';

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
  return (
    <form className="card card-pad stack" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
      <h3>{tx('Profile', 'Perfil')}</h3>
      <div className="grid2">
        <Field label={tx('First name', 'Nombre')}><input className="input" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></Field>
        <Field label={tx('Last name', 'Apellidos')}><input className="input" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
        <Field label={tx('Phone', 'Teléfono')}><input className="input" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field label={tx('Language', 'Idioma')}>
          <select className="input" value={form.locale} onChange={(e) => setForm({ ...form, locale: e.target.value as Locale })}>
            <option value="es">Español</option>
            <option value="en">English</option>
          </select>
        </Field>
      </div>
      <p className="small muted">{tx('Email', 'Correo')}: {me!.user.email}</p>
      <ErrorAlert error={save.error} />
      <div><button className="btn primary" disabled={save.isPending}>{tx('Save', 'Guardar')}</button></div>
    </form>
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
    <form className="card card-pad stack" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
      <h3>{tx('Password', 'Contraseña')}</h3>
      <div className="grid2">
        <Field label={tx('Current password', 'Contraseña actual')}><input className="input" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} required /></Field>
        <Field label={tx('New password', 'Nueva contraseña')} hint={tx('At least 10 characters, with letters and numbers.', 'Al menos 10 caracteres, con letras y números.')}>
          <input className="input" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} required minLength={10} />
        </Field>
      </div>
      <ErrorAlert error={m.error} />
      <div><button className="btn" disabled={m.isPending}>{tx('Change password', 'Cambiar contraseña')}</button></div>
    </form>
  );
}

function TwoFactorCard() {
  const { me, refresh } = useSession();
  const { tx } = useI18n();
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [password, setPassword] = useState('');
  const start = useMutation({ mutationFn: () => api.post<{ secret: string; qrDataUrl: string }>('/auth/two-factor/setup/start'), onSuccess: setSetup });
  const confirm = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>('/auth/two-factor/setup/confirm', { code }),
    onSuccess: async (r) => {
      setSetup(null);
      setCode('');
      setCodes(r.recoveryCodes);
      await refresh();
    },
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
  return (
    <div className="card card-pad stack">
      <div className="row between">
        <h3>{tx('Two-step sign-in', 'Verificación en dos pasos')}</h3>
        <span className={`badge ${on ? 'ok' : 'warn'}`}>{on ? tx('On', 'Activada') : tx('Off', 'Desactivada')}</span>
      </div>
      <p className="muted">{tx('A 6-digit code from an authenticator app on your phone, asked after your password.', 'Un código de 6 dígitos de una app de autenticación en tu móvil, que se pide después de la contraseña.')}</p>
      {codes && (
        <div className="stack tight">
          <div className="alert info">{tx('Save these recovery codes. Each one works once if you lose your phone. They will not be shown again.', 'Guarda estos códigos de recuperación. Cada uno sirve una vez si pierdes el móvil. No se volverán a mostrar.')}</div>
          <div className="codes">{codes.map((c) => <span key={c}>{c}</span>)}</div>
          <div><button className="btn small" onClick={() => setCodes(null)}>{tx('I saved them', 'Ya los he guardado')}</button></div>
        </div>
      )}
      {!on && !setup && <div><button className="btn primary" onClick={() => start.mutate()} disabled={start.isPending}>{tx('Turn on', 'Activar')}</button></div>}
      <ErrorAlert error={start.error} />
      {setup && (
        <form className="stack" onSubmit={(e) => (e.preventDefault(), confirm.mutate())}>
          <img className="qr" src={setup.qrDataUrl} alt={tx('QR code', 'Código QR')} />
          <p className="small muted" style={{ textAlign: 'center' }}>{tx('Key', 'Clave')}: <code>{setup.secret}</code></p>
          <Field label={tx('6-digit code', 'Código de 6 dígitos')}><input className="input" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} required /></Field>
          <ErrorAlert error={confirm.error} />
          <div className="row">
            <button className="btn primary" disabled={confirm.isPending || code.length < 6}>{tx('Confirm', 'Confirmar')}</button>
            <button type="button" className="btn ghost" onClick={() => setSetup(null)}>{tx('Cancel', 'Cancelar')}</button>
          </div>
        </form>
      )}
      {on && !me!.role.requireTwoFactor && <div><button className="btn danger" onClick={() => setDisabling(true)}>{tx('Turn off', 'Desactivar')}</button></div>}
      {on && me!.role.requireTwoFactor && <p className="small muted">{tx('Your role requires it, so it stays on.', 'Tu rol lo exige, así que se mantiene activada.')}</p>}
      {disabling && (
        <Modal
          title={tx('Turn off two-step sign-in', 'Desactivar verificación en dos pasos')}
          onClose={() => setDisabling(false)}
          footer={<button className="btn danger solid" onClick={() => disable.mutate()} disabled={disable.isPending || !password}>{tx('Turn off', 'Desactivar')}</button>}
        >
          <div className="stack">
            <Field label={tx('Your password', 'Tu contraseña')}><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus /></Field>
            <ErrorAlert error={disable.error} />
          </div>
        </Modal>
      )}
    </div>
  );
}

interface SessionRow { id: string; ip: string; userAgent: string; createdAt: string; lastSeenAt: string; current: boolean }

const device = (ua: string) => {
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [br, os].filter(Boolean).join(' · ') || ua.slice(0, 40) || '—';
};

function SessionsCard() {
  const { tx, formatDate } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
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
  return (
    <div className="card">
      <div className="card-pad row between" style={{ paddingBottom: 8 }}>
        <h3>{tx('Where you are signed in', 'Dónde has iniciado sesión')}</h3>
        <button className="btn small danger" onClick={() => all.mutate()}>{tx('Sign out everywhere', 'Cerrar sesión en todas partes')}</button>
      </div>
      <div className="table-wrap">
        <table className="table">
          <tbody>
            {(q.data ?? []).map((s) => (
              <tr key={s.id}>
                <td>
                  <div style={{ fontWeight: 600 }}>{device(s.userAgent)} {s.current && <span className="badge gold">{tx('This device', 'Este dispositivo')}</span>}</div>
                  <div className="small muted">{s.ip} · {tx('last active', 'última actividad')} {formatDate(s.lastSeenAt, true)}</div>
                </td>
                <td style={{ textAlign: 'right' }}>
                  {!s.current && <button className="btn small" onClick={() => revoke.mutate(s.id)}>{tx('Sign out', 'Cerrar')}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ProfilePage() {
  return (
    <div className="stack">
      <ProfileCard />
      <CalendarCard />
      <TwoFactorCard />
      <PasswordCard />
      <SessionsCard />
    </div>
  );
}
