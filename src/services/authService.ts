import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { exportUserSnapshot, importUserSnapshot, type WirdiExportSnapshot } from '../db/wirdiDb';

export interface AuthUserProfile {
  id: string;
  email: string;
  fullName: string;
  provider: string;
}

export interface AuthSnapshot {
  configured: boolean;
  loading: boolean;
  googleEnabled: boolean;
  user: AuthUserProfile | null;
  syncing: boolean;
  lastCloudSyncAt: number | null;
  syncError: string | null;
  cloudRestoreRevision: number;
}

type AuthListener = (snap: AuthSnapshot) => void;

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

let client: SupabaseClient | null = null;
function getSupabase(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

function mapAuthErrorAr(msg: string): string {
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  if (lower.includes('email not confirmed')) return 'يرجى تأكيد بريدك الإلكتروني أولاً من الرسالة المرسلة إليك.';
  if (lower.includes('user already registered') || lower.includes('already been registered'))
    return 'هذا البريد مسجّل مسبقاً — جرّب «تسجيل الدخول».';
  if (lower.includes('password should be at least')) return 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.';
  if (lower.includes('unable to validate email') || lower.includes('invalid email'))
    return 'صيغة البريد الإلكتروني غير صحيحة.';
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider'))
    return 'تسجيل الدخول عبر Google يحتاج تفعيله أولاً من لوحة Supabase (Authentication ← Providers ← Google). يمكنك حالياً استخدام البريد الإلكتروني وكلمة المرور مباشرة.';
  if (lower.includes('rate limit') || lower.includes('too many requests'))
    return 'محاولات كثيرة خلال وقت قصير. انتظر دقيقة ثم حاول مجدداً.';
  return 'تعذر إتمام العملية حالياً. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.';
}

function toProfile(user: User | null): AuthUserProfile | null {
  if (!user) return null;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const fullName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (user.email ? user.email.split('@')[0] : 'مستخدم يُسر');
  const provider =
    (user.app_metadata && typeof user.app_metadata.provider === 'string' && user.app_metadata.provider) || 'email';
  return {
    id: user.id,
    email: user.email || '',
    fullName,
    provider,
  };
}

class WirdiAuthAndCloudService {
  private listeners = new Set<AuthListener>();
  private initialized = false;
  private autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private state: AuthSnapshot = {
    configured: Boolean(SUPABASE_URL && SUPABASE_KEY),
    loading: Boolean(SUPABASE_URL && SUPABASE_KEY),
    googleEnabled: false,
    user: null,
    syncing: false,
    lastCloudSyncAt: null,
    syncError: null,
    cloudRestoreRevision: 0,
  };

  public getSupabaseCallbackUrl(): string {
    return SUPABASE_URL ? `${SUPABASE_URL.replace(/\/$/, '')}/auth/v1/callback` : '';
  }

  public getSupabaseProvidersDashboardUrl(): string {
    const match = /^https:\/\/([a-z0-9-]+)\.supabase\.co/i.exec(SUPABASE_URL);
    return match ? `https://supabase.com/dashboard/project/${match[1]}/auth/providers` : 'https://supabase.com/dashboard';
  }

  public async checkGoogleProviderEnabled(): Promise<boolean> {
    if (!SUPABASE_URL || !SUPABASE_KEY) return false;
    try {
      const res = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/auth/v1/settings`, {
        headers: { apikey: SUPABASE_KEY },
      });
      if (!res.ok) return this.state.googleEnabled;
      const json = (await res.json()) as { external?: { google?: boolean } };
      const enabled = Boolean(json?.external?.google);
      if (enabled !== this.state.googleEnabled) {
        this.state = { ...this.state, googleEnabled: enabled };
        this.emit();
      }
      return enabled;
    } catch {
      return this.state.googleEnabled;
    }
  }

  private emit() {
    const copy = { ...this.state };
    for (const l of this.listeners) l(copy);
  }

  public getSnapshot(): AuthSnapshot {
    return { ...this.state };
  }

  public subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    const sb = getSupabase();
    if (!sb) {
      this.state = { ...this.state, configured: false, loading: false };
      this.emit();
      return;
    }

    try {
      const [{ data }, googleEnabled] = await Promise.all([
        sb.auth.getSession(),
        this.checkGoogleProviderEnabled(),
      ]);
      const profile = toProfile(data.session?.user ?? null);
      this.state = { ...this.state, loading: false, googleEnabled, user: profile };
      this.emit();
      if (profile) {
        await this.refreshProfileNameFromTable(profile.id);
        void this.syncNow('auto');
      }
    } catch {
      this.state = { ...this.state, loading: false };
      this.emit();
    }

    sb.auth.onAuthStateChange((event, session) => {
      const profile = toProfile(session?.user ?? null);
      const prevUserId = this.state.user?.id ?? null;
      this.state = {
        ...this.state,
        loading: false,
        user: profile,
        syncError: profile ? this.state.syncError : null,
      };
      this.emit();

      if (profile && (event === 'SIGNED_IN' || profile.id !== prevUserId)) {
        void this.refreshProfileNameFromTable(profile.id);
        void this.syncNow('auto');
      }
    });
  }

  private async refreshProfileNameFromTable(userId: string): Promise<void> {
    const sb = getSupabase();
    if (!sb) return;
    try {
      const { data } = await sb
        .from('wirdi_profiles')
        .select('full_name')
        .eq('user_id', userId)
        .maybeSingle();
      if (data?.full_name && this.state.user?.id === userId) {
        this.state = {
          ...this.state,
          user: { ...this.state.user, fullName: data.full_name },
        };
        this.emit();
      }
    } catch {
      // Non-fatal
    }
  }

  public async signUpWithEmail(params: {
    fullName: string;
    email: string;
    password: string;
  }): Promise<{ needsEmailConfirmation: boolean }> {
    const sb = getSupabase();
    if (!sb) throw new Error('خدمة الحسابات السحابية غير مفعّلة حالياً.');
    const fullName = params.fullName.trim();
    const email = params.email.trim().toLowerCase();
    if (fullName.length < 2) throw new Error('اكتب اسمك (حرفان على الأقل).');
    if (!email.includes('@')) throw new Error('اكتب بريداً إلكترونياً صحيحاً.');
    if (params.password.length < 6) throw new Error('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');

    const { data, error } = await sb.auth.signUp({
      email,
      password: params.password,
      options: {
        data: { full_name: fullName },
        emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    });
    if (error) throw new Error(mapAuthErrorAr(error.message));

    if (data.session?.user) {
      const profile = toProfile(data.session.user);
      this.state = { ...this.state, user: profile };
      this.emit();
      await this.syncNow('push');
      return { needsEmailConfirmation: false };
    }
    return { needsEmailConfirmation: true };
  }

  public async signInWithEmail(params: { email: string; password: string }): Promise<void> {
    const sb = getSupabase();
    if (!sb) throw new Error('خدمة الحسابات السحابية غير مفعّلة حالياً.');
    const email = params.email.trim().toLowerCase();
    if (!email.includes('@')) throw new Error('اكتب بريداً إلكترونياً صحيحاً.');
    if (!params.password) throw new Error('أدخل كلمة المرور.');

    const { data, error } = await sb.auth.signInWithPassword({
      email,
      password: params.password,
    });
    if (error) throw new Error(mapAuthErrorAr(error.message));

    const profile = toProfile(data.user);
    this.state = { ...this.state, user: profile };
    this.emit();
    await this.syncNow('auto');
  }

  public async signInWithGoogle(): Promise<void> {
    const sb = getSupabase();
    if (!sb) throw new Error('خدمة الحسابات السحابية غير مفعّلة حالياً.');

    // Always verify Google OAuth is enabled in Supabase BEFORE redirecting so the user never hits a raw 400 JSON page
    const isGoogleEnabled = await this.checkGoogleProviderEnabled();
    if (!isGoogleEnabled) {
      throw new Error(
        'تسجيل الدخول عبر Google غير مفعّل بعد في لوحة Supabase. فعّله من Authentication ← Providers ← Google (بإدخال Google Client ID وSecret) وسيعمل الزر تلقائياً — أو سجّل الآن بالاسم والبريد وكلمة المرور أعلاه.',
      );
    }

    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    const { data, error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: { prompt: 'select_account' },
        skipBrowserRedirect: true,
      },
    });
    if (error) throw new Error(mapAuthErrorAr(error.message));
    if (data?.url && typeof window !== 'undefined') {
      window.location.assign(data.url);
    }
  }

  public async updateDisplayName(fullName: string): Promise<void> {
    const sb = getSupabase();
    const user = this.state.user;
    if (!sb || !user) throw new Error('سجّل دخولك أولاً لتحديث الاسم.');
    const clean = fullName.trim();
    if (clean.length < 2) throw new Error('اكتب اسماً من حرفين على الأقل.');

    const { error: authErr } = await sb.auth.updateUser({ data: { full_name: clean } });
    if (authErr) throw new Error(mapAuthErrorAr(authErr.message));

    await sb.from('wirdi_profiles').upsert(
      {
        user_id: user.id,
        full_name: clean,
        email: user.email,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );

    this.state = {
      ...this.state,
      user: { ...user, fullName: clean },
    };
    this.emit();
  }

  public async sendPasswordReset(email: string): Promise<void> {
    const sb = getSupabase();
    if (!sb) throw new Error('خدمة الحسابات السحابية غير مفعّلة حالياً.');
    const clean = email.trim().toLowerCase();
    if (!clean.includes('@')) throw new Error('اكتب بريدك الإلكتروني أولاً لنرسل لك رابط استعادة كلمة المرور.');
    const { error } = await sb.auth.resetPasswordForEmail(clean, {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    });
    if (error) throw new Error(mapAuthErrorAr(error.message));
  }

  public async signOut(): Promise<void> {
    const sb = getSupabase();
    if (!sb) return;
    if (this.autoSyncTimer) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
    await sb.auth.signOut();
    this.state = {
      ...this.state,
      user: null,
      syncing: false,
      syncError: null,
    };
    this.emit();
  }

  public scheduleAutoCloudSync(): void {
    if (!this.state.user || !this.state.configured) return;
    if (this.autoSyncTimer) clearTimeout(this.autoSyncTimer);
    this.autoSyncTimer = setTimeout(() => {
      this.autoSyncTimer = null;
      void this.syncNow('push');
    }, 4000);
  }

  public async syncNow(mode: 'auto' | 'push' | 'pull' = 'auto'): Promise<'pushed' | 'pulled' | 'noop'> {
    const sb = getSupabase();
    const user = this.state.user;
    if (!sb || !user) return 'noop';
    if (this.state.syncing) return 'noop';

    this.state = { ...this.state, syncing: true, syncError: null };
    this.emit();

    try {
      const { data: existingRow, error: fetchErr } = await sb
        .from('wirdi_user_backups')
        .select('payload, updated_at')
        .eq('user_id', user.id)
        .maybeSingle();

      if (fetchErr) throw fetchErr;

      const localSnap = await exportUserSnapshot();
      const localCount =
        localSnap.srsCards.length +
        localSnap.reviewLogs.length +
        localSnap.bookmarks.length +
        localSnap.notes.length;

      const cloudRow = existingRow as { payload?: WirdiExportSnapshot; updated_at?: string } | null;
      const cloudPayload = cloudRow?.payload;
      const cloudUpdatedMs = cloudRow?.updated_at ? Date.parse(cloudRow.updated_at) : 0;

      const shouldPull =
        mode === 'pull' ||
        (mode === 'auto' &&
          Boolean(cloudPayload) &&
          (localCount === 0 || (this.state.lastCloudSyncAt === null && cloudUpdatedMs > 0)));

      if (shouldPull) {
        if (!cloudPayload) {
          if (mode === 'pull') {
            throw new Error('لا توجد نسخة محفوظة في حسابك بعد. اضغط «احفظ تقدمي الآن» أولاً.');
          }
        } else {
          await importUserSnapshot(cloudPayload);
          // After merging cloud into local, push merged state back if local also had new items
          if (localCount > 0 && mode === 'auto') {
            const merged = await exportUserSnapshot();
            await sb.from('wirdi_user_backups').upsert(
              {
                user_id: user.id,
                display_name: user.fullName,
                payload: merged,
                device_label: typeof navigator !== 'undefined' ? navigator.platform || 'web' : 'web',
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'user_id' },
            );
          }
          this.state = {
            ...this.state,
            syncing: false,
            lastCloudSyncAt: Date.now(),
            cloudRestoreRevision: this.state.cloudRestoreRevision + 1,
          };
          this.emit();
          return 'pulled';
        }
      }

      // Push local snapshot to Supabase
      const { error: upsertErr } = await sb.from('wirdi_user_backups').upsert(
        {
          user_id: user.id,
          display_name: user.fullName,
          payload: localSnap,
          device_label: typeof navigator !== 'undefined' ? navigator.platform || 'web' : 'web',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );
      if (upsertErr) throw upsertErr;

      this.state = {
        ...this.state,
        syncing: false,
        lastCloudSyncAt: Date.now(),
      };
      this.emit();
      return 'pushed';
    } catch (err) {
      const text =
        err instanceof Error && /[\u0600-\u06FF]/.test(err.message)
          ? err.message
          : 'تعذر المزامنة السحابية حالياً. بياناتك محفوظة محلياً.';
      this.state = { ...this.state, syncing: false, syncError: text };
      this.emit();
      if (mode !== 'auto') throw new Error(text);
      return 'noop';
    }
  }
}

export const authService = new WirdiAuthAndCloudService();
