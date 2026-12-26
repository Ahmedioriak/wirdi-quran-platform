import { exportUserSnapshot, importUserSnapshot, type WirdiExportSnapshot } from '../db/wirdiDb';

export interface CloudSyncConfigStatus {
  configured: boolean;
  provider: 'supabase' | 'local-only';
  messageAr: string;
}

export function getCloudSyncStatus(): CloudSyncConfigStatus {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (url && anonKey) {
    return {
      configured: true,
      provider: 'supabase',
      messageAr: 'المزامنة السحابية عبر Supabase مفعّلة ومهيّأة.',
    };
  }
  return {
    configured: false,
    provider: 'local-only',
    messageAr:
      'يعمل التطبيق حالياً بالتخزين المحلي (IndexedDB) + التصدير/الاستيراد ونقل رمز المزامنة بين الأجهزة. لتفعيل المزامنة السحابية التلقائية عبر Supabase أضف VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY.',
  };
}

/**
 * Encodes the user's progress snapshot into a portable UTF-8 safe sync token
 * for quick multi-device transfer (e.g., phone <-> desktop) without requiring a cloud account.
 */
export async function generatePortableSyncCode(): Promise<string> {
  const snapshot = await exportUserSnapshot();
  const json = JSON.stringify(snapshot);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `WIRDI1:${btoa(binary)}`;
}

export async function restoreFromPortableSyncCode(code: string) {
  const trimmed = code.trim();
  if (!trimmed.startsWith('WIRDI1:')) {
    throw new Error('رمز المزامنة غير صالح (يجب أن يبدأ بـ WIRDI1:).');
  }
  const b64 = trimmed.slice('WIRDI1:'.length);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const json = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(json) as WirdiExportSnapshot;
  return importUserSnapshot(parsed);
}

/**
 * Optional Supabase REST cloud push/pull (only runs when user configures VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY).
 * Requires a `wirdi_sync_snapshots (sync_key text primary key, payload jsonb, updated_at timestamptz)` table.
 */
export async function pushSnapshotToSupabase(syncKey: string): Promise<void> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !anonKey) {
    throw new Error('المزامنة السحابية غير مفعّلة — يرجى ضبط مفاتيح Supabase أولاً أو استخدام التصدير اليدوي.');
  }
  const snapshot = await exportUserSnapshot();
  const res = await fetch(`${url}/rest/v1/wirdi_sync_snapshots`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify({
      sync_key: syncKey.trim(),
      payload: snapshot,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) {
    throw new Error(`تعذر الرفع إلى Supabase (HTTP ${res.status})`);
  }
}

export async function pullSnapshotFromSupabase(syncKey: string) {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !anonKey) {
    throw new Error('المزامنة السحابية غير مفعّلة — يرجى ضبط مفاتيح Supabase أولاً أو استخدام الاستيراد اليدوي.');
  }
  const res = await fetch(
    `${url}/rest/v1/wirdi_sync_snapshots?sync_key=eq.${encodeURIComponent(syncKey.trim())}&select=payload`,
    {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
    },
  );
  if (!res.ok) {
    throw new Error(`تعذر الجلب من Supabase (HTTP ${res.status})`);
  }
  const rows = (await res.json()) as Array<{ payload: WirdiExportSnapshot }>;
  if (!rows.length) {
    throw new Error('لم يتم العثور على نسخة محفوظة لهذا المفتاح.');
  }
  return importUserSnapshot(rows[0].payload);
}
