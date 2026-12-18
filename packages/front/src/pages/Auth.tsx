import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { MailIcon, SmartphoneIcon } from 'lucide-react';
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

/** A short wait before another code can be asked for, so a mail is not sent twice by accident. */
function useCooldown(seconds: number) {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= now) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [until, now]);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return { left, start: () => (setUntil(Date.now() + seconds * 1000), setNow(Date.now())) };
}

function CodeInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <input
      className="input text-center text-xl tracking-[0.4em] tabular-nums"
      inputMode="numeric"
      autoComplete="one-time-code"
      autoFocus={autoFocus}
      maxLength={14}
      placeholder="••••••"
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/[^\dA-Za-z-]/g, ''))}
      required
    />
  );
}

/** Two-factor setup during sign-in: an emailed code (simplest) or an authenticator app. */
/** On the demo database the made-up people cannot get mail, so their code is shown here instead. */
function DemoCode({ code }: { code?: string }) {
  const { tx } = useI18n();
  if (!code) return null;
  return (
    <div className="demo-code">
      {tx('Demo account: this address gets no mail, so here is the code', 'Cuenta de demo: esta dirección no recibe correo, así que aquí tienes el código')}
      <strong>{code.slice(0, 3)} {code.slice(3)}</strong>
    </div>
  );
}

function TwoFactorSetup({ challengeToken, onDone }: { challengeToken: string; onDone: (codes: string[]) => void }) {
  const { tx } = useI18n();
  // Emailed codes are the standard, so setup starts there; an app stays available from that screen.
  const [method, setMethod] = useState<'email' | 'totp' | null>('email');
  if (method === 'email') return <EmailSetup challengeToken={challengeToken} onDone={onDone} onBack={() => setMethod(null)} />;
  if (method === 'totp') return <AppSetup challengeToken={challengeToken} onDone={onDone} onBack={() => setMethod(null)} />;
  return (
    <div className="stack">
      <div>
        <h1>{tx('Protect your account', 'Protege tu cuenta')}</h1>
        <p className="muted">{tx('Every account needs a second step at sign-in. Choose how you want to get your code.', 'Todas las cuentas necesitan un segundo paso al iniciar sesión. Elige cómo quieres recibir tu código.')}</p>
      </div>
      <button type="button" className="method-choice" onClick={() => setMethod('email')}>
        <MailIcon />
        <span>
          <strong>{tx('Code by email', 'Código por email')} <em>{tx('Recommended', 'Recomendado')}</em></strong>
          <small>{tx('We email you a 6-digit code each time you sign in. Nothing to install.', 'Te enviamos un código de 6 dígitos por email cada vez que entras. Sin instalar nada.')}</small>
        </span>
      </button>
      <button type="button" className="method-choice" onClick={() => setMethod('totp')}>
        <SmartphoneIcon />
        <span>
          <strong>{tx('Authenticator app', 'App de autenticación')}</strong>
          <small>{tx('Google Authenticator, Microsoft Authenticator or 1Password. Works without email.', 'Google Authenticator, Microsoft Authenticator o 1Password. Funciona sin email.')}</small>
        </span>
      </button>
    </div>
  );
}

function EmailSetup({ challengeToken, onDone, onBack }: { challengeToken: string; onDone: (codes: string[]) => void; onBack: () => void }) {
  const { tx } = useI18n();
  const [code, setCode] = useState('');
  const wait = useCooldown(30);
  const send = useMutation({
    mutationFn: () => api.post<{ emailHint: string; demoCode?: string }>('/auth/two-factor/challenge-setup/email/start', { challengeToken }),
    onSuccess: () => wait.start(),
  });
  const confirm = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>('/auth/two-factor/challenge-setup/email/confirm', { challengeToken, code }),
    onSuccess: (r) => onDone(r.recoveryCodes),
  });
  useEffect(() => {
    send.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), confirm.mutate())}>
      <div>
        <h1>{tx('Check your email', 'Revisa tu email')}</h1>
        <p className="muted">
          {send.data
            ? tx(`We sent a 6-digit code to ${send.data.emailHint}. It works for 10 minutes.`, `Hemos enviado un código de 6 dígitos a ${send.data.emailHint}. Vale durante 10 minutos.`)
            : tx('Sending you a code…', 'Enviándote un código…')}
        </p>
      </div>
      <ErrorAlert error={send.error} />
      <DemoCode code={send.data?.demoCode} />
      <Field label={tx('6-digit code', 'Código de 6 dígitos')}>
        <CodeInput value={code} onChange={setCode} autoFocus />
      </Field>
      <ErrorAlert error={confirm.error} />
      <button className="btn primary block" disabled={confirm.isPending || code.length < 6}>{tx('Turn on and continue', 'Activar y continuar')}</button>
      <div className="row between small">
        <button type="button" className="btn ghost small" onClick={onBack}>{tx('Use another method', 'Usar otro método')}</button>
        <button type="button" className="btn ghost small" disabled={send.isPending || wait.left > 0} onClick={() => send.mutate()}>
          {wait.left > 0 ? tx(`Send again in ${wait.left}s`, `Reenviar en ${wait.left}s`) : tx('Send a new code', 'Enviar otro código')}
        </button>
      </div>
    </form>
  );
}

/** Shows the QR code and finishes authenticator setup during sign-in or after an invite. */
function AppSetup({ challengeToken, onDone, onBack }: { challengeToken: string; onDone: (codes: string[]) => void; onBack: () => void }) {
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
        <h1>{tx('Set up your authenticator app', 'Configura tu app de autenticación')}</h1>
        <p className="muted">
          {tx(
            'Scan this code with an authenticator app (Google Authenticator, Microsoft Authenticator or 1Password), then type the 6-digit code it shows.',
            'Escanea este código con una app de autenticación (Google Authenticator, Microsoft Authenticator o 1Password) y escribe el código de 6 dígitos que aparece.',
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
        <CodeInput value={code} onChange={setCode} />
      </Field>
      <ErrorAlert error={confirm.error} />
      <button className="btn primary block" disabled={confirm.isPending || code.length < 6}>{tx('Turn on and continue', 'Activar y continuar')}</button>
      <button type="button" className="btn ghost small" onClick={onBack}>{tx('Use another method', 'Usar otro método')}</button>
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
  const challengeToken = 'challengeToken' in result ? result.challengeToken : '';
  const byEmail = result.next === 'two_factor' && result.method === 'email';
  const [hint, setHint] = useState(result.next === 'two_factor' ? result.emailHint : undefined);
  const [demoCode, setDemoCode] = useState(result.next === 'two_factor' ? result.demoCode : undefined);
  const wait = useCooldown(30);
  const verify = useMutation({
    mutationFn: () => api.post<LoginResult>('/auth/two-factor/verify', { challengeToken, code }),
    onSuccess: finish,
  });
  const resend = useMutation({
    mutationFn: () => api.post<{ emailHint: string; demoCode?: string }>('/auth/two-factor/resend', { challengeToken }),
    onSuccess: (r) => (setHint(r.emailHint), setDemoCode(r.demoCode), wait.start()),
  });
  if (codes) return <RecoveryCodes codes={codes} onContinue={finish} />;
  if (result.next === 'two_factor_setup') return <TwoFactorSetup challengeToken={result.challengeToken} onDone={setCodes} />;
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), verify.mutate())}>
      <div>
        <h1>{tx('Two-step check', 'Verificación en dos pasos')}</h1>
        <p className="muted">
          {byEmail
            ? tx(`We sent a 6-digit code to ${hint ?? 'your email'}. It works for 10 minutes. You can also use a recovery code.`, `Hemos enviado un código de 6 dígitos a ${hint ?? 'tu email'}. Vale durante 10 minutos. También puedes usar un código de recuperación.`)
            : tx('Type the 6-digit code from your authenticator app, or one of your recovery codes.', 'Escribe el código de 6 dígitos de tu app de autenticación, o uno de tus códigos de recuperación.')}
        </p>
      </div>
      {byEmail && <DemoCode code={demoCode} />}
      <Field label={tx('Code', 'Código')}>
        <CodeInput value={code} onChange={setCode} autoFocus />
      </Field>
      <ErrorAlert error={verify.error ?? resend.error} />
      <button className="btn primary block" disabled={verify.isPending || code.length < 6}>{tx('Sign in', 'Entrar')}</button>
      {byEmail && (
        <button type="button" className="btn ghost small" disabled={resend.isPending || wait.left > 0} onClick={() => resend.mutate()}>
          {wait.left > 0 ? tx(`Send again in ${wait.left}s`, `Reenviar en ${wait.left}s`) : tx('Didn’t get it? Send a new code', '¿No te ha llegado? Enviar otro código')}
        </button>
      )}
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
            <div className="alert info">{tx('Next, we will email you a 6-digit code to confirm it is you. Every account at the agency uses it.', 'Después te enviaremos por email un código de 6 dígitos para confirmar que eres tú. Todas las cuentas de la agencia lo usan.')}</div>
          )}
          <ErrorAlert error={accept.error} />
          <button className="btn primary block" disabled={accept.isPending || password !== confirm || !invite.data}>{tx('Join', 'Unirme')}</button>
        </form>
      )}
    </AuthLayout>
  );
}
