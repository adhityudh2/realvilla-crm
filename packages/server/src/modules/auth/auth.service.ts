import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { hash, verify } from '@node-rs/argon2';
import { AccessContext } from '@realvilla/shared';
import { authenticator } from 'otplib';
import * as QRCode from 'qrcode';
import { randomInt } from 'node:crypto';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { env } from '../../config/env';
import { decrypt, encrypt, randomToken, sha256 } from '../../common/crypto';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { AuthToken, AuthTokenType, Role, Session, User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { SettingsService } from '../settings/settings.service';

authenticator.options = { window: 1 };

export const SESSION_COOKIE = 'rv_session';
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const SESSION_MAX_DAYS = 30;
const EMAIL_CODE_MINUTES = 10;
const EMAIL_CODE_MAX_TRIES = 5;
const EMAIL_CODE_RESEND_SECONDS = 30;

/** "yudha@example.com" becomes "yu***@example.com", so the screen says where the code went without showing the whole address. */
export const maskEmail = (email: string) => {
  const [name, domain] = email.split('@');
  return `${name.slice(0, 2)}${'*'.repeat(Math.max(3, name.length - 2))}@${domain}`;
};
const TOKEN_TTL_MINUTES: Record<AuthTokenType, number> = {
  invite: 60 * 24 * 7,
  password_reset: 60,
  two_factor_challenge: 10,
};

export type LoginResult =
  | { next: 'done'; sessionToken: string; expiresAt: Date }
  | { next: 'two_factor'; challengeToken: string; method: 'totp' | 'email'; emailHint?: string }
  | { next: 'two_factor_setup'; challengeToken: string };

export const passwordSchemaMessage = 'Use at least 10 characters, with letters and numbers.';

export const assertStrongPassword = (password: string) => {
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new BadRequestException({ code: 'WEAK_PASSWORD', message: passwordSchemaMessage });
  }
};

@Injectable()
export class AuthService {
  private dummyHash?: Promise<string>;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    @InjectRepository(AuthToken) private readonly tokens: Repository<AuthToken>,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
  ) {}

  hashPassword(password: string) {
    return hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  }

  // ---------- tokens ----------

  async issueToken(userId: string, type: AuthTokenType): Promise<string> {
    const token = randomToken();
    // A new token of the same type replaces older unused ones.
    await this.tokens.update({ userId, type, usedAt: IsNull() }, { usedAt: new Date() });
    await this.tokens.insert({
      userId,
      type,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + TOKEN_TTL_MINUTES[type] * 60_000),
    });
    return token;
  }

  async peekToken(token: string, type: AuthTokenType): Promise<AuthToken> {
    const row = await this.tokens.findOne({
      where: { tokenHash: sha256(token), type, usedAt: IsNull(), expiresAt: MoreThan(new Date()) },
    });
    if (!row) throw new BadRequestException({ code: 'TOKEN_INVALID', message: 'This link is invalid or has expired.' });
    return row;
  }

  async consumeToken(token: string, type: AuthTokenType): Promise<AuthToken> {
    const row = await this.peekToken(token, type);
    await this.tokens.update({ id: row.id }, { usedAt: new Date() });
    return row;
  }

  // ---------- sessions ----------

  async createSession(user: User, meta: RequestMeta): Promise<LoginResult> {
    const token = randomToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_MAX_DAYS * 86_400_000);
    await this.sessions.insert({
      userId: user.id,
      tokenHash: sha256(token),
      ip: meta.ip,
      userAgent: meta.userAgent,
      lastSeenAt: now,
      expiresAt,
    });
    await this.users.update({ id: user.id }, { lastLoginAt: now, failedLoginCount: 0, lockedUntil: null });
    await this.audit.log({ userId: user.id, action: 'auth.sign_in', summary: user.email, meta });
    return { next: 'done', sessionToken: token, expiresAt };
  }

  /** Resolves a session cookie into the signed-in user, enforcing idle timeout. */
  async resolveSession(token: string | undefined): Promise<AuthState | null> {
    if (!token) return null;
    const session = await this.sessions.findOne({ where: { tokenHash: sha256(token), revokedAt: IsNull() } });
    if (!session) return null;
    const now = Date.now();
    const agency = await this.settings.getAgency();
    const idleLimit = agency.sessionTimeoutMinutes * 60_000;
    if (session.expiresAt.getTime() < now || now - session.lastSeenAt.getTime() > idleLimit) {
      await this.sessions.update({ id: session.id }, { revokedAt: new Date() });
      return null;
    }
    const user = await this.users.findOne({ where: { id: session.userId }, relations: { role: true } });
    if (!user || user.status !== 'active') return null;
    if (now - session.lastSeenAt.getTime() > 60_000) {
      await this.sessions.update({ id: session.id }, { lastSeenAt: new Date() });
    }
    return { user, role: user.role, session, access: this.accessContext(user, user.role, agency.colleagueVisibility) };
  }

  accessContext(user: User, role: Role, agencyVisibility: AccessContext['agencyVisibility']): AccessContext {
    return {
      userId: user.id,
      agencyVisibility,
      role: {
        key: role.key,
        objects: role.objects,
        fieldGroups: role.fieldGroups,
        colleagueVisibility: role.colleagueVisibility,
        publishMode: role.publishMode,
        flags: role.flags,
      },
    };
  }

  logAction(userId: string, action: string, meta: RequestMeta) {
    return this.audit.log({ userId, action, meta });
  }

  async revokeSession(sessionId: string) {
    await this.sessions.update({ id: sessionId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  async revokeAllSessions(userId: string, exceptSessionId?: string) {
    const qb = this.sessions
      .createQueryBuilder()
      .update()
      .set({ revokedAt: () => 'now()' })
      .where('user_id = :userId AND revoked_at IS NULL', { userId });
    if (exceptSessionId) qb.andWhere('id <> :exceptSessionId', { exceptSessionId });
    await qb.execute();
  }

  listSessions(userId: string) {
    return this.sessions.find({
      where: { userId, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { lastSeenAt: 'DESC' },
    });
  }

  // ---------- sign in ----------

  async login(emailInput: string, password: string, meta: RequestMeta): Promise<LoginResult> {
    const email = emailInput.trim().toLowerCase();
    const user = await this.users.findOne({ where: { email }, relations: { role: true } });
    const invalid = () => new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' });

    if (!user || !user.passwordHash || user.status !== 'active') {
      // Spend comparable time so the response does not reveal whether the email exists.
      this.dummyHash ??= this.hashPassword('not-a-real-password-1');
      await verify(await this.dummyHash, password).catch(() => false);
      await this.audit.log({ userId: user?.id ?? null, action: 'auth.sign_in_failed', summary: email, meta });
      throw invalid();
    }
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new UnauthorizedException({
        code: 'LOCKED',
        message: `Too many failed attempts. Try again after ${LOCK_MINUTES} minutes or reset your password.`,
      });
    }
    const ok = await verify(user.passwordHash, password).catch(() => false);
    if (!ok) {
      const failed = user.failedLoginCount + 1;
      await this.users.update(
        { id: user.id },
        {
          failedLoginCount: failed,
          lockedUntil: failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        },
      );
      await this.audit.log({ userId: user.id, action: 'auth.sign_in_failed', summary: email, meta });
      throw invalid();
    }
    if (user.totpEnabled) {
      const challengeToken = await this.issueToken(user.id, 'two_factor_challenge');
      if (user.twoFactorMethod === 'email') {
        const { demoCode } = await this.sendEmailCode(user, true, true);
        return { next: 'two_factor', challengeToken, method: 'email', emailHint: maskEmail(user.email), ...(demoCode ? { demoCode } : {}) };
      }
      return { next: 'two_factor', challengeToken, method: 'totp' };
    }
    if (user.role.requireTwoFactor) {
      return { next: 'two_factor_setup', challengeToken: await this.issueToken(user.id, 'two_factor_challenge') };
    }
    return this.createSession(user, meta);
  }

  private async userFromChallenge(challengeToken: string): Promise<{ user: User; tokenId: string }> {
    const row = await this.peekToken(challengeToken, 'two_factor_challenge');
    const user = await this.users.findOne({ where: { id: row.userId } });
    if (!user || user.status !== 'active') throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Sign in again.' });
    return { user, tokenId: row.id };
  }

  // ---------- emailed codes ----------

  private emailCodeHash = (userId: string, code: string) => sha256(`${userId}:${code}`);

  /** Emails a six-digit code that lasts ten minutes. A new code replaces the last one; asking again within 30 seconds is refused. */
  async sendEmailCode(user: User, signingIn: boolean, afterPassword = false): Promise<{ demoCode?: string }> {
    // A right password always gets a code; asking again without one waits 30 seconds.
    if (!afterPassword && user.emailCodeSentAt && Date.now() - new Date(user.emailCodeSentAt).getTime() < EMAIL_CODE_RESEND_SECONDS * 1000) {
      throw new BadRequestException({ code: 'TOO_SOON', message: 'A code was sent a moment ago. Wait a few seconds before asking for another.' });
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const now = new Date();
    await this.users.update(
      { id: user.id },
      { emailCodeHash: this.emailCodeHash(user.id, code), emailCodeExpiresAt: new Date(now.getTime() + EMAIL_CODE_MINUTES * 60_000), emailCodeSentAt: now, emailCodeAttempts: 0 },
    );
    // Demo people on a throwaway demo database (never production) have addresses on the reserved .test domain, which no
    // mail can reach. There the code is handed back so the sign-in screen can show it.
    if (env.DEMO_DATABASE === '1' && process.env.VERCEL_ENV !== 'production' && /@[^@]+\.test$/i.test(user.email)) return { demoCode: code };
    const es = user.locale === 'es';
    const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
    const sent = await this.mail.send({
      to: user.email,
      subject: es ? `${spaced} es tu código de REALVILLA CRM` : `${spaced} is your REALVILLA CRM code`,
      text: es
        ? `Hola ${user.firstName}:\n\nTu código para ${signingIn ? 'entrar en' : 'activar la verificación por correo de'} REALVILLA CRM es:\n\n${spaced}\n\nCaduca en ${EMAIL_CODE_MINUTES} minutos. Si no has sido tú, cambia tu contraseña.`
        : `Hi ${user.firstName},\n\nYour code to ${signingIn ? 'sign in to' : 'turn on email verification for'} REALVILLA CRM is:\n\n${spaced}\n\nIt expires in ${EMAIL_CODE_MINUTES} minutes. If this was not you, change your password.`,
      html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1c1917"><p>${es ? 'Hola' : 'Hi'} ${user.firstName.replace(/[<>&]/g, '')},</p><p>${es ? 'Tu código de REALVILLA CRM es:' : 'Your REALVILLA CRM code is:'}</p><p style="font-size:30px;letter-spacing:6px;font-weight:bold">${code}</p><p style="color:#78716c">${es ? `Caduca en ${EMAIL_CODE_MINUTES} minutos. Si no has sido tú, cambia tu contraseña.` : `It expires in ${EMAIL_CODE_MINUTES} minutes. If this was not you, change your password.`}</p></div>`,
    });
    if (!sent.ok) throw new BadRequestException({ code: 'EMAIL_FAILED', message: 'The code could not be emailed. Try again in a moment.' });
    return {};
  }

  /** Checks an emailed code: right, not expired, and fewer than five wrong tries. Used up once it works. */
  private async checkEmailCode(user: User, clean: string): Promise<boolean> {
    if (!user.emailCodeHash || !user.emailCodeExpiresAt || new Date(user.emailCodeExpiresAt).getTime() < Date.now()) return false;
    if (user.emailCodeAttempts >= EMAIL_CODE_MAX_TRIES) return false;
    if (/^\d{6}$/.test(clean) && this.emailCodeHash(user.id, clean) === user.emailCodeHash) {
      await this.users.update({ id: user.id }, { emailCodeHash: null, emailCodeExpiresAt: null, emailCodeAttempts: 0 });
      return true;
    }
    if (/^\d{6}$/.test(clean)) await this.users.update({ id: user.id }, { emailCodeAttempts: user.emailCodeAttempts + 1 });
    return false;
  }

  async resendChallengeCode(challengeToken: string) {
    const { user } = await this.userFromChallenge(challengeToken);
    if (!user.totpEnabled || user.twoFactorMethod !== 'email') throw new BadRequestException({ code: 'VALIDATION', message: 'This account does not use emailed codes.' });
    const { demoCode } = await this.sendEmailCode(user, true);
    return { emailHint: maskEmail(user.email), ...(demoCode ? { demoCode } : {}) };
  }

  /** Checks an authenticator or emailed code, or a one-time recovery code (which is then used up). */
  private async checkSecondFactor(user: User, code: string): Promise<boolean> {
    const clean = code.replace(/\s|-/g, '');
    if (user.twoFactorMethod === 'email') {
      if (await this.checkEmailCode(user, clean)) return true;
    } else if (user.totpSecretEnc && /^\d{6}$/.test(clean) && authenticator.check(clean, decrypt(user.totpSecretEnc))) return true;
    const recoveryHash = sha256(clean.toLowerCase());
    if (user.recoveryCodeHashes.includes(recoveryHash)) {
      await this.users.update(
        { id: user.id },
        { recoveryCodeHashes: user.recoveryCodeHashes.filter((h) => h !== recoveryHash) },
      );
      return true;
    }
    return false;
  }

  async verifyTwoFactor(challengeToken: string, code: string, meta: RequestMeta): Promise<LoginResult> {
    const { user, tokenId } = await this.userFromChallenge(challengeToken);
    if (!user.totpEnabled || !(await this.checkSecondFactor(user, code))) {
      await this.audit.log({ userId: user.id, action: 'auth.two_factor_failed', meta });
      throw new UnauthorizedException({ code: 'INVALID_CODE', message: 'The code is not valid. Try the newest code.' });
    }
    await this.tokens.update({ id: tokenId }, { usedAt: new Date() });
    return this.createSession(user, meta);
  }

  // ---------- two-factor setup ----------

  async startTwoFactorSetup(user: User) {
    // Switching from emailed codes to an app is allowed; setting the app up twice is not.
    if (user.totpEnabled && user.twoFactorMethod !== 'email') throw new BadRequestException({ code: 'ALREADY_ENABLED', message: 'Two-factor sign-in is already on.' });
    const secret = authenticator.generateSecret();
    await this.users.update({ id: user.id }, { totpSecretEnc: encrypt(secret) });
    const otpauthUrl = authenticator.keyuri(user.email, 'REALVILLA CRM', secret);
    return { secret, otpauthUrl, qrDataUrl: await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 }) };
  }

  async confirmTwoFactorSetup(userId: string, code: string, meta: RequestMeta): Promise<string[]> {
    const user = await this.users.findOneByOrFail({ id: userId });
    if (!user.totpSecretEnc || !authenticator.check(code.replace(/\s/g, ''), decrypt(user.totpSecretEnc))) {
      throw new BadRequestException({ code: 'INVALID_CODE', message: 'The code is not valid. Try the newest code.' });
    }
    return this.enableTwoFactor(user, 'totp', meta);
  }

  private async enableTwoFactor(user: User, method: 'totp' | 'email', meta: RequestMeta): Promise<string[]> {
    const recoveryCodes = Array.from({ length: 8 }, () => randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, 'x').slice(0, 8));
    await this.users.update(
      { id: user.id },
      {
        totpEnabled: true,
        twoFactorMethod: method,
        recoveryCodeHashes: recoveryCodes.map((c) => sha256(c)),
        ...(method === 'email' ? { totpSecretEnc: null } : {}),
      },
    );
    await this.audit.log({ userId: user.id, action: 'auth.two_factor_enabled', objectKey: 'user', recordId: user.id, summary: method, meta });
    return recoveryCodes;
  }

  /** Two-factor by email: a code goes to the user's address, and typing it back turns it on. */
  async startEmailTwoFactor(user: User) {
    if (user.totpEnabled && user.twoFactorMethod === 'email') throw new BadRequestException({ code: 'ALREADY_ENABLED', message: 'Two-factor sign-in is already on.' });
    const fresh = await this.users.findOneByOrFail({ id: user.id });
    const { demoCode } = await this.sendEmailCode(fresh, false);
    return { emailHint: maskEmail(fresh.email), ...(demoCode ? { demoCode } : {}) };
  }

  async confirmEmailTwoFactor(userId: string, code: string, meta: RequestMeta): Promise<string[]> {
    const user = await this.users.findOneByOrFail({ id: userId });
    if (user.totpEnabled && user.twoFactorMethod === 'email') throw new BadRequestException({ code: 'ALREADY_ENABLED', message: 'Two-factor sign-in is already on.' });
    if (!(await this.checkEmailCode(user, code.replace(/\s|-/g, '')))) {
      throw new BadRequestException({ code: 'INVALID_CODE', message: 'The code is not valid. Use the newest code we emailed you.' });
    }
    return this.enableTwoFactor(user, 'email', meta);
  }

  async startEmailSetupFromChallenge(challengeToken: string) {
    const { user } = await this.userFromChallenge(challengeToken);
    return this.startEmailTwoFactor(user);
  }

  async confirmEmailSetupFromChallenge(challengeToken: string, code: string, meta: RequestMeta) {
    const { user, tokenId } = await this.userFromChallenge(challengeToken);
    const recoveryCodes = await this.confirmEmailTwoFactor(user.id, code, meta);
    await this.tokens.update({ id: tokenId }, { usedAt: new Date() });
    const fresh = await this.users.findOneByOrFail({ id: user.id });
    const session = await this.createSession(fresh, meta);
    return { session, recoveryCodes };
  }

  async startTwoFactorSetupFromChallenge(challengeToken: string) {
    const { user } = await this.userFromChallenge(challengeToken);
    return this.startTwoFactorSetup(user);
  }

  async confirmTwoFactorSetupFromChallenge(challengeToken: string, code: string, meta: RequestMeta) {
    const { user, tokenId } = await this.userFromChallenge(challengeToken);
    const recoveryCodes = await this.confirmTwoFactorSetup(user.id, code, meta);
    await this.tokens.update({ id: tokenId }, { usedAt: new Date() });
    const fresh = await this.users.findOneByOrFail({ id: user.id });
    const session = await this.createSession(fresh, meta);
    return { session, recoveryCodes };
  }

  async disableTwoFactor(auth: AuthState, password: string, meta: RequestMeta) {
    if (auth.role.requireTwoFactor) {
      throw new ForbiddenException({ code: 'TWO_FACTOR_REQUIRED', message: 'Your role requires two-factor sign-in.' });
    }
    await this.assertPassword(auth.user, password);
    await this.users.update({ id: auth.user.id }, { totpEnabled: false, totpSecretEnc: null, recoveryCodeHashes: [], emailCodeHash: null, emailCodeExpiresAt: null });
    await this.audit.log({ userId: auth.user.id, action: 'auth.two_factor_disabled', objectKey: 'user', recordId: auth.user.id, meta });
  }

  // ---------- passwords ----------

  private async assertPassword(user: User, password: string) {
    const fresh = await this.users.findOneByOrFail({ id: user.id });
    if (!fresh.passwordHash || !(await verify(fresh.passwordHash, password).catch(() => false))) {
      throw new BadRequestException({ code: 'INVALID_PASSWORD', message: 'Your current password is incorrect.' });
    }
  }

  async changePassword(auth: AuthState, current: string, next: string, meta: RequestMeta) {
    await this.assertPassword(auth.user, current);
    assertStrongPassword(next);
    await this.users.update({ id: auth.user.id }, { passwordHash: await this.hashPassword(next) });
    await this.revokeAllSessions(auth.user.id, auth.session.id);
    await this.audit.log({ userId: auth.user.id, action: 'auth.password_changed', objectKey: 'user', recordId: auth.user.id, meta });
  }

  async requestPasswordReset(emailInput: string, meta: RequestMeta) {
    const email = emailInput.trim().toLowerCase();
    const user = await this.users.findOne({ where: { email } });
    // Always answer the same way so the form does not reveal which emails exist.
    if (!user || user.status !== 'active') return;
    const token = await this.issueToken(user.id, 'password_reset');
    const link = `${env.FRONT_URL}/reset-password?token=${token}`;
    const es = user.locale === 'es';
    await this.mail.send({
      to: user.email,
      subject: es ? 'Restablecer tu contraseña de REALVILLA CRM' : 'Reset your REALVILLA CRM password',
      text: es
        ? `Hola ${user.firstName}:\n\nPara elegir una nueva contraseña, abre este enlace (caduca en 1 hora):\n${link}\n\nSi no lo has pedido tú, ignora este correo.`
        : `Hi ${user.firstName},\n\nTo choose a new password, open this link (it expires in 1 hour):\n${link}\n\nIf you did not ask for this, ignore this email.`,
    });
    await this.audit.log({ userId: user.id, action: 'auth.password_reset_requested', meta });
  }

  async resetPassword(token: string, password: string, meta: RequestMeta) {
    assertStrongPassword(password);
    const row = await this.consumeToken(token, 'password_reset');
    await this.users.update(
      { id: row.userId },
      { passwordHash: await this.hashPassword(password), failedLoginCount: 0, lockedUntil: null },
    );
    await this.revokeAllSessions(row.userId);
    await this.audit.log({ userId: row.userId, action: 'auth.password_reset', objectKey: 'user', recordId: row.userId, meta });
  }

  // ---------- invitations ----------

  async describeInvite(token: string) {
    const row = await this.peekToken(token, 'invite');
    const user = await this.users.findOneOrFail({ where: { id: row.userId }, relations: { role: true } });
    return {
      email: user.email,
      firstName: user.firstName,
      locale: user.locale,
      roleName: user.locale === 'es' ? user.role.nameEs : user.role.nameEn,
      requireTwoFactor: user.role.requireTwoFactor,
    };
  }

  async acceptInvite(token: string, password: string, meta: RequestMeta): Promise<LoginResult> {
    assertStrongPassword(password);
    const row = await this.consumeToken(token, 'invite');
    const user = await this.users.findOneOrFail({ where: { id: row.userId }, relations: { role: true } });
    if (user.status === 'deactivated') throw new BadRequestException({ code: 'TOKEN_INVALID', message: 'This invitation is no longer valid.' });
    await this.users.update({ id: user.id }, { passwordHash: await this.hashPassword(password), status: 'active' });
    await this.audit.log({ userId: user.id, action: 'user.invite_accepted', objectKey: 'user', recordId: user.id, meta });
    const fresh = await this.users.findOneOrFail({ where: { id: user.id }, relations: { role: true } });
    if (fresh.role.requireTwoFactor) {
      return { next: 'two_factor_setup', challengeToken: await this.issueToken(user.id, 'two_factor_challenge') };
    }
    return this.createSession(fresh, meta);
  }
}
