import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { ME_KEY } from '../auth';
import { useI18n } from '../i18n';
import type { LoginResult } from '../types';
import { ErrorAlert, Field, LangSwitch, Logo } from '../ui';

function AuthLayout({ children }: { children: ReactNode }) {
  const { tx } = useI18n();
  return (
    <div className="auth">
      <div className="auth-art">
        <Logo height={22} light />
        <h2>{tx('Every buyer, owner and home in one place.', 'Cada comprador, propietario e inmueble en un solo lugar.')}</h2>
        <span className="small" style={{ color: '#8f8a80' }}>REALVILLA CRM</span>
      </div>
      <div className="auth-form" style={{ position: 'relative' }}>
        <LangSwitch className="lang-switch" />
        <div className="auth-box stack">{children}</div>
      </div>
    </div>
  );
}

/** Shows the QR code and finishes two-factor setup during sign-in or after an invite. */
function TwoFactorSetup({ challengeToken, onDone }: { challengeToken: string; onDone: (codes: string[]) => void }) {
  const { tx } = useI18n();
  const [code, setCode] = useState('');
  const start = useQuery({
    queryKey: ['2fa-setup', challengeToken],
    queryFn: () => api.post<{ secret: string; qrDataUrl: string }>('/auth/two-factor/challenge-setup/start', { challengeToken }),
    staleTime: Infinity,
    retry: false,
  });
  const confirm = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>('/auth/two-factor/challenge-setup/confirm', { challengeToken, code }),
    onSuccess: (r) => onDone(r.recoveryCodes),
  });
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), confirm.mutate())}>
      <div>
        <h1>{tx('Protect your account', 'Protege tu cuenta')}</h1>
        <p className="muted">
          {tx(
            'Your role needs a second step at sign-in. Scan this code with an authenticator app (Google Authenticator, Microsoft Authenticator or 1Password), then type the 6-digit code it shows.',
            'Tu rol necesita un segundo paso al iniciar sesión. Escanea este código con una app de autenticación (Google Authenticator, Microsoft Authenticator o 1Password) y escribe el código de 6 dígitos que aparece.',
          )}
        </p>
      </div>
      <ErrorAlert error={start.error} />
      {start.data && (
        <>
          <img className="qr" src={start.data.qrDataUrl} alt={tx('QR code for the authenticator app', 'Código QR para la app de autenticación')} />
          <p className="small muted" style={{ textAlign: 'center' }}>
            {tx('Or enter this key by hand:', 'O introduce esta clave a mano:')} <code>{start.data.secret}</code>
          </p>
        </>
      )}
      <Field label={tx('6-digit code', 'Código de 6 dígitos')}>
        <input className="input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
      </Field>
      <ErrorAlert error={confirm.error} />
      <button className="btn primary block" disabled={confirm.isPending || code.length < 6}>{tx('Turn on and continue', 'Activar y continuar')}</button>
    </form>
  );
}

function RecoveryCodes({ codes, onContinue }: { codes: string[]; onContinue: () => void }) {
  const { tx } = useI18n();
  return (
    <div className="stack">
      <div>
        <h1>{tx('Save your recovery codes', 'Guarda tus códigos de recuperación')}</h1>
        <p className="muted">
          {tx(
            'If you lose your phone, each code lets you sign in once. Keep them somewhere safe, such as your password manager. They will not be shown again.',
            'Si pierdes el móvil, cada código te permite entrar una vez. Guárdalos en un lugar seguro, como tu gestor de contraseñas. No se volverán a mostrar.',
          )}
        </p>
      </div>
      <div className="codes">{codes.map((c) => <span key={c}>{c}</span>)}</div>
      <button className="btn ghost small" onClick={() => navigator.clipboard?.writeText(codes.join('\n'))}>{tx('Copy codes', 'Copiar códigos')}</button>
      <button className="btn primary block" onClick={onContinue}>{tx('I saved them, continue', 'Ya los he guardado, continuar')}</button>
    </div>
  );
}

/** Follows the server's answer: done, a code to type, or two-factor to set up. */
function useAfterLogin() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await qc.invalidateQueries({ queryKey: ME_KEY });
    navigate('/', { replace: true });
  };
}

function SecondStep({ result, finish }: { result: LoginResult; finish: () => void }) {
  const { tx } = useI18n();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const verify = useMutation({
    mutationFn: () => api.post<LoginResult>('/auth/two-factor/verify', { challengeToken: 'challengeToken' in result ? result.challengeToken : '', code }),
    onSuccess: finish,
  });
  if (codes) return <RecoveryCodes codes={codes} onContinue={finish} />;
  if (result.next === 'two_factor_setup') return <TwoFactorSetup challengeToken={result.challengeToken} onDone={setCodes} />;
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), verify.mutate())}>
      <div>
        <h1>{tx('Two-step check', 'Verificación en dos pasos')}</h1>
        <p className="muted">{tx('Type the 6-digit code from your authenticator app, or one of your recovery codes.', 'Escribe el código de 6 dígitos de tu app de autenticación, o uno de tus códigos de recuperación.')}</p>
      </div>
      <Field label={tx('Code', 'Código')}>
        <input className="input" autoFocus autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
      </Field>
      <ErrorAlert error={verify.error} />
      <button className="btn primary block" disabled={verify.isPending || code.length < 6}>{tx('Sign in', 'Entrar')}</button>
    </form>
  );
}

export function LoginPage() {
  const { tx } = useI18n();
  const finish = useAfterLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const login = useMutation({
    mutationFn: () => api.post<LoginResult>('/auth/login', { email, password }),
    onSuccess: (r) => r.next === 'done' && finish(),
  });
  const result = login.data;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate();
  };
  return (
    <AuthLayout>
      {result && result.next !== 'done' ? (
        <SecondStep result={result} finish={finish} />
      ) : (
        <form className="stack" onSubmit={submit}>
          <div>
            <h1>{tx('Sign in', 'Iniciar sesión')}</h1>
            <p className="muted">{tx('Welcome back to REALVILLA CRM.', 'Bienvenido de nuevo a REALVILLA CRM.')}</p>
          </div>
          <Field label={tx('Email', 'Correo')}>
            <input className="input" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label={tx('Password', 'Contraseña')}>
            <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <ErrorAlert error={login.error} />
          <button className="btn primary block" disabled={login.isPending}>{tx('Sign in', 'Entrar')}</button>
          <Link to="/forgot-password" className="small muted" style={{ textAlign: 'center' }}>{tx('Forgot your password?', '¿Has olvidado tu contraseña?')}</Link>
        </form>
      )}
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const { tx } = useI18n();
  const [email, setEmail] = useState('');
  const m = useMutation({ mutationFn: () => api.post('/auth/password/forgot', { email }) });
  return (
    <AuthLayout>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <div>
          <h1>{tx('Reset your password', 'Restablecer contraseña')}</h1>
          <p className="muted">{tx('We will email you a link that works for one hour.', 'Te enviaremos un enlace por correo válido durante una hora.')}</p>
        </div>
        {m.isSuccess ? (
          <div className="alert ok">{tx('If that email belongs to a user, a reset link is on its way.', 'Si ese correo pertenece a un usuario, el enlace ya está en camino.')}</div>
        ) : (
          <>
            <Field label={tx('Email', 'Correo')}>
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </Field>
            <ErrorAlert error={m.error} />
            <button className="btn primary block" disabled={m.isPending}>{tx('Send link', 'Enviar enlace')}</button>
          </>
        )}
        <Link to="/login" className="small muted" style={{ textAlign: 'center' }}>{tx('Back to sign in', 'Volver a iniciar sesión')}</Link>
      </form>
    </AuthLayout>
  );
}

function NewPasswordFields({ password, setPassword, confirm, setConfirm }: { password: string; setPassword: (v: string) => void; confirm: string; setConfirm: (v: string) => void }) {
  const { tx } = useI18n();
  return (
    <>
      <Field label={tx('New password', 'Nueva contraseña')} hint={tx('At least 10 characters, with letters and numbers.', 'Al menos 10 caracteres, con letras y números.')}>
        <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} />
      </Field>
      <Field label={tx('Repeat password', 'Repite la contraseña')}>
        <input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
      </Field>
      {confirm && password !== confirm && <div className="alert warn">{tx('The passwords do not match.', 'Las contraseñas no coinciden.')}</div>}
    </>
  );
}

export function ResetPasswordPage() {
  const { tx } = useI18n();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const m = useMutation({ mutationFn: () => api.post('/auth/password/reset', { token, password }) });
  return (
    <AuthLayout>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <h1>{tx('Choose a new password', 'Elige una nueva contraseña')}</h1>
        {m.isSuccess ? (
          <>
            <div className="alert ok">{tx('Your password has changed. Other devices were signed out.', 'Tu contraseña ha cambiado. Se ha cerrado la sesión en los demás dispositivos.')}</div>
            <Link to="/login" className="btn primary block">{tx('Sign in', 'Iniciar sesión')}</Link>
          </>
        ) : (
          <>
            <NewPasswordFields password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} />
            <ErrorAlert error={m.error} />
            <button className="btn primary block" disabled={m.isPending || !token || password !== confirm}>{tx('Save password', 'Guardar contraseña')}</button>
          </>
        )}
      </form>
    </AuthLayout>
  );
}

export function InvitePage() {
  const { tx, setLocale } = useI18n();
  const finish = useAfterLogin();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: async () => {
      const r = await api.get<{ email: string; firstName: string; locale: 'en' | 'es'; roleName: string; requireTwoFactor: boolean }>(`/auth/invite/${encodeURIComponent(token)}`);
      setLocale(r.locale);
      return r;
    },
    retry: false,
    enabled: !!token,
  });
  const accept = useMutation({
    mutationFn: () => api.post<LoginResult>('/auth/invite/accept', { token, password }),
    onSuccess: (r) => r.next === 'done' && finish(),
  });
  return (
    <AuthLayout>
      {accept.data && accept.data.next !== 'done' ? (
        <SecondStep result={accept.data} finish={finish} />
      ) : invite.isError || !token ? (
        <div className="stack">
          <h1>{tx('Invitation', 'Invitación')}</h1>
          <div className="alert error">{tx('This invitation is no longer valid. Ask your administrator for a new one.', 'Esta invitación ya no es válida. Pide una nueva a tu administrador.')}</div>
        </div>
      ) : (
        <form className="stack" onSubmit={(e) => (e.preventDefault(), accept.mutate())}>
          <div>
            <h1>{invite.data ? tx(`Welcome, ${invite.data.firstName}`, `Bienvenido, ${invite.data.firstName}`) : tx('Welcome', 'Bienvenido')}</h1>
            {invite.data && (
              <p className="muted">
                {tx(`You join REALVILLA CRM as ${invite.data.roleName}. Choose a password for ${invite.data.email}.`, `Te unes a REALVILLA CRM como ${invite.data.roleName}. Elige una contraseña para ${invite.data.email}.`)}
              </p>
            )}
          </div>
          <NewPasswordFields password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} />
          {invite.data?.requireTwoFactor && (
            <div className="alert info">{tx('Next, you will set up a sign-in code on your phone.', 'Después configurarás un código de acceso en tu móvil.')}</div>
          )}
          <ErrorAlert error={accept.error} />
          <button className="btn primary block" disabled={accept.isPending || password !== confirm || !invite.data}>{tx('Join', 'Unirme')}</button>
        </form>
      )}
    </AuthLayout>
  );
}
