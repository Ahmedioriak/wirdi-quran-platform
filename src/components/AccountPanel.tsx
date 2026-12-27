import React, { useState } from 'react';
import {
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  Eye,
  EyeOff,
  Loader,
  LogOut,
  Mail,
  User,
} from 'lucide-react';
import { authService, type AuthSnapshot } from '../services/authService';
import { Button, Notice, Section, Segmented, toast } from './ui';

interface AccountPanelProps {
  authSnap: AuthSnapshot;
  onCloudRestored: () => void;
}

const GoogleIcon: React.FC<{ className?: string }> = ({ className = 'size-4.5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

export const AccountPanel: React.FC<AccountPanelProps> = ({ authSnap, onCloudRestored }) => {
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error' | 'warn'; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      if (mode === 'signup') {
        const res = await authService.signUpWithEmail({ fullName, email, password });
        if (res.needsEmailConfirmation) {
          setMsg({
            tone: 'warn',
            text: 'تم إنشاء الحساب! افتح رسالة التأكيد في بريدك الإلكتروني ثم سجّل الدخول لتتزامن بياناتك تلقائياً.',
          });
        } else {
          toast('تم إنشاء حسابك وحفظ تقدمك في السحابة.');
          setMsg({ tone: 'ok', text: 'تم إنشاء حسابك وربط المزامنة السحابية التلقائية بنجاح.' });
        }
      } else {
        await authService.signInWithEmail({ email, password });
        onCloudRestored();
        toast('مرحباً بعودتك! تمت مزامنة تقدمك.');
        setMsg({ tone: 'ok', text: 'تم تسجيل الدخول واستعادة تقدمك من السحابة بنجاح.' });
      }
      setPassword('');
    } catch (err) {
      setMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : 'تعذر إتمام الطلب. حاول مجدداً.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setMsg(null);
    setGoogleBusy(true);
    try {
      await authService.signInWithGoogle();
    } catch (err) {
      setMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : 'تعذر بدء تسجيل الدخول عبر Google.',
      });
      setGoogleBusy(false);
    }
  };

  const handleSaveName = async () => {
    setBusy(true);
    try {
      await authService.updateDisplayName(draftName);
      setEditingName(false);
      toast('تم تحديث اسمك.');
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'تعذر تحديث الاسم.' });
    } finally {
      setBusy(false);
    }
  };

  const handleManualSync = async (dir: 'push' | 'pull') => {
    setMsg(null);
    try {
      const res = await authService.syncNow(dir);
      if (res === 'pulled') {
        onCloudRestored();
        setMsg({ tone: 'ok', text: 'تمت استعادة أحدث نسخة من حسابك السحابي بنجاح.' });
        toast('استُعيد تقدمك من السحابة.');
      } else if (res === 'pushed') {
        setMsg({ tone: 'ok', text: 'تم حفظ تقدمك الحالي في حسابك السحابي بنجاح.' });
        toast('حُفظ تقدمك في السحابة.');
      }
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'تعذر المزامنة حالياً.' });
    }
  };

  if (!authSnap.configured) {
    return (
      <div className="mx-auto max-w-3xl">
        <Notice tone="warn">
          خدمة الحسابات السحابية غير مهيّأة في متغيرات البيئة حالياً. يمكنك استخدام النسخ الاحتياطي ورمز النقل في
          «النسخ والنقل بين الأجهزة».
        </Notice>
      </div>
    );
  }

  if (authSnap.loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader className="size-6 animate-spin text-primary" aria-label="جارٍ التحقق من الجلسة" />
      </div>
    );
  }

  // ---- Signed-In Profile & Automatic Cloud Sync View ----
  if (authSnap.user) {
    const lastSyncText = authSnap.lastCloudSyncAt
      ? new Date(authSnap.lastCloudSyncAt).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })
      : 'جاهز للمزامنة';

    return (
      <div className="mx-auto max-w-3xl space-y-6">
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        {authSnap.syncError ? <Notice tone="error">{authSnap.syncError}</Notice> : null}

        <Section title="حسابك في يُسر" hint="بياناتك تُحفظ تلقائياً وتنتقل معك لأي جهاز تسجّل الدخول فيه.">
          <div className="card space-y-4 p-4 sm:p-5">
            <div className="flex items-center gap-3.5">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-lg font-semibold text-primary-ink">
                {authSnap.user.fullName.slice(0, 1)}
              </div>
              <div className="min-w-0 flex-1">
                {editingName ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      aria-label="الاسم الجديد"
                      className="field min-w-0 flex-1"
                    />
                    <Button size="sm" disabled={busy} onClick={() => void handleSaveName()}>
                      حفظ
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingName(false)}>
                      إلغاء
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-base font-semibold">{authSnap.user.fullName}</h2>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftName(authSnap.user?.fullName || '');
                        setEditingName(true);
                      }}
                      className="text-xs font-medium text-primary-ink hover:underline"
                    >
                      تعديل
                    </button>
                  </div>
                )}
                <p dir="ltr" className="truncate text-right text-xs text-ink-2">
                  {authSnap.user.email}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas px-3.5 py-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-primary-ink">
                {authSnap.syncing ? (
                  <Loader className="size-3.5 animate-spin" />
                ) : (
                  <Check className="size-3.5" />
                )}
                {authSnap.syncing ? 'جارٍ المزامنة السحابية…' : 'المزامنة السحابية التلقائية مفعّلة'}
              </span>
              <span className="tabular text-ink-2">آخر حفظ: {lastSyncText}</span>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="tonal"
                disabled={authSnap.syncing}
                icon={<CloudUpload className="size-4" />}
                onClick={() => void handleManualSync('push')}
              >
                احفظ تقدمي الآن
              </Button>
              <Button
                variant="outline"
                disabled={authSnap.syncing}
                icon={<CloudDownload className="size-4" />}
                onClick={() => void handleManualSync('pull')}
              >
                استعد من السحابة
              </Button>
            </div>
          </div>
        </Section>

        <div className="flex justify-start">
          <Button
            variant="ghost"
            icon={<LogOut className="size-4" />}
            onClick={async () => {
              await authService.signOut();
              toast('تم تسجيل الخروج. بياناتك لا تزال محفوظة على هذا الجهاز.');
            }}
          >
            تسجيل الخروج
          </Button>
        </div>
      </div>
    );
  }

  // ---- Signed-Out Auth Form (Email + Password + Name & Google OAuth) ----
  return (
    <div className="mx-auto max-w-md space-y-5">
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}

      <div className="card space-y-5 p-5">
        <div className="space-y-1 text-center">
          <div className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-primary-soft text-primary-ink">
            <Cloud className="size-5" />
          </div>
          <h2 className="font-kufi text-xl font-semibold">احفظ وردك في كل أجهزتك</h2>
          <p className="text-xs leading-relaxed text-ink-2">
            أنشئ حساباً باسمك وبريدك لتحفظ خطتك ومراجعاتك ودقائق استماعك وعلاماتك حتى لو غيّرت هاتفك.
          </p>
        </div>

        <Segmented
          label="نوع الدخول"
          value={mode}
          onChange={(v) => {
            setMode(v);
            setMsg(null);
          }}
          options={[
            { value: 'signup', label: 'حساب جديد' },
            { value: 'login', label: 'تسجيل الدخول' },
          ]}
        />

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {mode === 'signup' ? (
            <div>
              <label htmlFor="wirdi-auth-name" className="mb-1 block text-xs font-medium text-ink-2">
                الاسم
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-2" />
                <input
                  id="wirdi-auth-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="مثال: أحمد"
                  className="field w-full ps-10"
                />
              </div>
            </div>
          ) : null}

          <div>
            <label htmlFor="wirdi-auth-email" className="mb-1 block text-xs font-medium text-ink-2">
              البريد الإلكتروني
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-2" />
              <input
                id="wirdi-auth-email"
                type="email"
                required
                dir="ltr"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="field w-full ps-10 text-left"
              />
            </div>
          </div>

          <div>
            <label htmlFor="wirdi-auth-password" className="mb-1 block text-xs font-medium text-ink-2">
              كلمة المرور
            </label>
            <div className="relative">
              <input
                id="wirdi-auth-password"
                type={showPass ? 'text' : 'password'}
                required
                minLength={6}
                dir="ltr"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="6 أحرف على الأقل"
                className="field w-full pe-11 text-left"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute end-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-ink-2 hover:text-ink"
              >
                {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? (
              <>
                <Loader className="size-4 animate-spin" />
                <span>جارٍ المعالجة…</span>
              </>
            ) : mode === 'signup' ? (
              'إنشاء الحساب وحفظ تقدمي'
            ) : (
              'تسجيل الدخول واستعادة تقدمي'
            )}
          </Button>
        </form>

        <div className="flex items-center gap-3 text-xs text-ink-2">
          <span className="h-px flex-1 bg-line" />
          <span>أو</span>
          <span className="h-px flex-1 bg-line" />
        </div>

        <Button
          variant="outline"
          size="lg"
          className="w-full"
          disabled={googleBusy}
          icon={googleBusy ? <Loader className="size-4 animate-spin" /> : <GoogleIcon />}
          onClick={() => void handleGoogle()}
        >
          {authSnap.googleEnabled ? 'المتابعة بحساب Google' : 'المتابعة بحساب Google (يحتاج تفعيل في Supabase)'}
        </Button>

        {!authSnap.googleEnabled ? (
          <details className="rounded-xl bg-canvas p-3 text-xs leading-relaxed text-ink-2">
            <summary className="cursor-pointer font-medium text-primary-ink">
              كيف أفعّل تسجيل الدخول عبر Google خلال دقيقة؟
            </summary>
            <ol className="mt-2 list-decimal space-y-1.5 ps-4">
              <li>
                افتح{' '}
                <a
                  href={authService.getSupabaseProvidersDashboardUrl()}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-primary-ink underline"
                >
                  لوحة مزودي الدخول في Supabase
                </a>{' '}
                وفعّل خيار <strong>Google</strong>.
              </li>
              <li>
                من Google Cloud Console أنشئ <strong>OAuth Client ID (Web)</strong> وأضف رابط الاسترجاع:
                <code dir="ltr" className="mt-1 block break-all rounded bg-surface px-2 py-1 text-[11px] text-ink">
                  {authService.getSupabaseCallbackUrl()}
                </code>
              </li>
              <li>الصق Client ID و Client Secret في Supabase واحفظ — سيعمل الزر تلقائياً فوراً.</li>
            </ol>
          </details>
        ) : null}
      </div>
    </div>
  );
};
