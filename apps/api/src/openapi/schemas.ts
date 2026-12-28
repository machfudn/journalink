import { z } from '@hono/zod-openapi';
import {
  loginSchema,
  refreshSchema,
  registerSchema,
  resolveConflictSchema,
  syncPullQuerySchema,
  syncPushRequestSchema,
} from '@journalink/shared';

// ---------- Umum & Error ----------

export const ErrorResponseSchema = z
  .object({
    error: z.string().openapi({ example: 'Data tidak valid' }),
    code: z
      .string()
      .optional()
      .openapi({ example: 'SESSION_EXPIRED', description: 'Kode error mesin opsional' }),
    details: z
      .any()
      .optional()
      .openapi({ description: 'Detail validasi tambahan jika tersedia' }),
  })
  .openapi('ErrorResponse', {
    description: 'Format respons error standar dari Journalink API',
  });

export const HealthResponseSchema = z
  .object({
    status: z.literal('ok').openapi({ example: 'ok' }),
    service: z.string().openapi({ example: 'journalink-api' }),
    timestamp: z.number().int().openapi({ example: 1735380000000 }),
  })
  .openapi('HealthResponse', {
    description: 'Respons status kesehatan layanan API',
  });

export const OkResponseSchema = z
  .object({
    ok: z.literal(true).openapi({ example: true }),
  })
  .openapi('OkResponse', {
    description: 'Respons sukses sederhana',
  });

// ---------- Auth ----------

export const ClientPlatformHeaderSchema = z.object({
  'X-Client-Platform': z
    .enum(['web', 'android'])
    .optional()
    .openapi({
      description:
        'Jika bernilai "android", server akan menyertakan refreshToken di body JSON selain cookie HttpOnly.',
      example: 'android',
    }),
});

export const RegisterRequestSchema = registerSchema.openapi('RegisterRequest', {
  description: 'Payload pendaftaran akun pengguna baru',
});

export const LoginRequestSchema = loginSchema.openapi('LoginRequest', {
  description: 'Payload login pengguna',
});

export const RefreshRequestSchema = refreshSchema.openapi('RefreshRequest', {
  description:
    'Payload opsional untuk rotasi refresh token. Client web cukup mengandalkan cookie HttpOnly jl_refresh.',
});

export const UserSchema = z
  .object({
    id: z.string().uuid().openapi({ example: '550e8400-e29b-41d4-a716-446655440000' }),
    email: z.string().email().openapi({ example: 'user@example.com' }),
    displayName: z.string().openapi({ example: 'Budi Santoso' }),
    createdAt: z.number().int().openapi({ example: 1735380000000 }),
  })
  .openapi('User', {
    description: 'Informasi profil publik pengguna',
  });

export const AuthSessionResponseSchema = z
  .object({
    accessToken: z.string().openapi({ description: 'JWT access token berdurasi singkat' }),
    refreshToken: z
      .string()
      .optional()
      .openapi({
        description:
          'Refresh token mentah. Hanya dikembalikan di body JSON jika header X-Client-Platform: android.',
      }),
    user: UserSchema,
  })
  .openapi('AuthSessionResponse', {
    description: 'Respons sesi autentikasi beserta profil pengguna',
  });

export const MeResponseSchema = z
  .object({
    user: UserSchema,
  })
  .openapi('MeResponse', {
    description: 'Respons profil pengguna yang sedang login',
  });

// ---------- Sync ----------

const MoodSchema = z
  .enum(['calm', 'happy', 'focused', 'tired', 'stressed', 'grateful'])
  .nullable();

export const JournalEntrySchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    localDate: z.string().openapi({ example: '2026-12-28' }),
    title: z.string(),
    titleHlc: z.string(),
    body: z.string(),
    bodyHlc: z.string(),
    mood: MoodSchema,
    moodHlc: z.string(),
    tags: z.array(z.string()),
    tagsHlc: z.string(),
    deletedAt: z.number().int().nullable(),
    deletedHlc: z.string(),
    updatedHlc: z.string(),
    serverSeq: z.number().int(),
    createdAt: z.number().int(),
  })
  .openapi('JournalEntry', {
    description: 'Entri jurnal tersinkronisasi dengan metadata HLC per field',
  });

export const ReminderSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    localDate: z.string().openapi({ example: '2026-12-28' }),
    localDateHlc: z.string(),
    dueTime: z.string().openapi({ example: '08:30' }),
    dueTimeHlc: z.string(),
    title: z.string(),
    titleHlc: z.string(),
    notes: z.string(),
    notesHlc: z.string(),
    completedAt: z.number().int().nullable(),
    completedHlc: z.string(),
    deletedAt: z.number().int().nullable(),
    deletedHlc: z.string(),
    updatedHlc: z.string(),
    serverSeq: z.number().int(),
    createdAt: z.number().int(),
  })
  .openapi('Reminder', {
    description: 'Pengingat tersinkronisasi dengan metadata HLC per field',
  });

export const ConflictSnapshotSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    entityType: z.literal('journal'),
    entityId: z.string(),
    localDate: z.string().openapi({ example: '2026-12-28' }),
    losingTitle: z.string(),
    losingBody: z.string(),
    losingHlc: z.string(),
    winningHlc: z.string(),
    resolvedAt: z.number().int().nullable(),
    serverSeq: z.number().int(),
    createdAt: z.number().int(),
  })
  .openapi('ConflictSnapshot', {
    description: 'Snapshot konflik versi jurnal yang kalah saat proses merge HLC',
  });

export const SyncPushRequestSchema = syncPushRequestSchema.openapi('SyncPushRequest', {
  description: 'Batch mutasi outbox (maksimal 50 item) untuk dikirim ke server',
});

export const SyncPushResponseSchema = z
  .object({
    ackedIds: z.array(z.string()).openapi({ description: 'Daftar mutationId yang berhasil diproses/idempoten' }),
    conflicts: z.array(ConflictSnapshotSchema),
    serverSeq: z.number().int().openapi({ description: 'Sequence server terbaru untuk pengguna ini' }),
  })
  .openapi('SyncPushResponse', {
    description: 'Respons hasil push batch mutasi sinkronisasi',
  });

export const SyncPullQuerySchema = syncPullQuerySchema.openapi('SyncPullQuery', {
  description: 'Parameter pagination inkremental untuk menarik perubahan dari server',
});

export const SyncPullResponseSchema = z
  .object({
    journalEntries: z.array(JournalEntrySchema),
    reminders: z.array(ReminderSchema),
    conflictSnapshots: z.array(ConflictSnapshotSchema),
    nextCursor: z.number().int(),
    hasMore: z.boolean(),
    resetRequired: z
      .boolean()
      .optional()
      .openapi({
        description:
          'Bernilai true jika cursor client tertinggal di belakang data yang sudah dipurge dan client harus melakukan full resync.',
      }),
  })
  .openapi('SyncPullResponse', {
    description: 'Respons perubahan data jurnal, pengingat, dan snapshot konflik sejak cursor terakhir',
  });

export const ResolveConflictRequestSchema = resolveConflictSchema.openapi('ResolveConflictRequest', {
  description: 'Payload untuk menandai snapshot konflik jurnal sudah diselesaikan',
});

export const ResolveConflictResponseSchema = z
  .object({
    ok: z.literal(true).openapi({ example: true }),
    serverSeq: z.number().int(),
  })
  .openapi('ResolveConflictResponse', {
    description: 'Respons sukses penyelesaian konflik',
  });
