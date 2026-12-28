import { z } from 'zod';

const localDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD');
const dueTimeSchema = z.string().regex(/^\d{2}:\d{2}$/, 'Format jam harus HH:mm');
const hlcSchema = z.string().max(64);
const moodSchema = z.enum(['calm', 'happy', 'focused', 'tired', 'stressed', 'grateful']).nullable();

export const registerSchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  password: z.string().min(8, 'Password minimal 8 karakter').max(128),
  displayName: z.string().trim().min(1).max(80),
  deviceId: z.string().min(3).max(64).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  password: z.string().min(1).max(128),
  deviceId: z.string().min(3).max(64).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(16).max(256).optional(),
  deviceId: z.string().min(3).max(64).optional(),
});

export const journalMutationPayloadSchema = z.object({
  id: z.string().min(4).max(80),
  localDate: localDateSchema,
  title: z.string().max(200),
  titleHlc: hlcSchema,
  body: z.string().max(50000),
  bodyHlc: hlcSchema,
  mood: moodSchema,
  moodHlc: hlcSchema,
  tags: z.array(z.string().trim().min(1).max(32)).max(15),
  tagsHlc: hlcSchema,
  deletedAt: z.number().int().nonnegative().nullable(),
  deletedHlc: hlcSchema,
  updatedHlc: hlcSchema,
  baseHlc: hlcSchema.nullable().optional(),
  createdAt: z.number().int().nonnegative(),
});

export const reminderMutationPayloadSchema = z.object({
  id: z.string().min(4).max(80),
  localDate: localDateSchema,
  localDateHlc: hlcSchema,
  dueTime: dueTimeSchema,
  dueTimeHlc: hlcSchema,
  title: z.string().min(1).max(200),
  titleHlc: hlcSchema,
  notes: z.string().max(4000),
  notesHlc: hlcSchema,
  completedAt: z.number().int().nonnegative().nullable(),
  completedHlc: hlcSchema,
  deletedAt: z.number().int().nonnegative().nullable(),
  deletedHlc: hlcSchema,
  updatedHlc: hlcSchema,
  createdAt: z.number().int().nonnegative(),
});

export const outboxMutationSchema = z.discriminatedUnion('entityType', [
  z.object({
    mutationId: z.string().min(8).max(80),
    entityType: z.literal('journal'),
    payload: journalMutationPayloadSchema,
    createdAt: z.number().int().nonnegative(),
  }),
  z.object({
    mutationId: z.string().min(8).max(80),
    entityType: z.literal('reminder'),
    payload: reminderMutationPayloadSchema,
    createdAt: z.number().int().nonnegative(),
  }),
]);

export const syncPushRequestSchema = z.object({
  deviceId: z.string().min(3).max(64),
  mutations: z.array(outboxMutationSchema).max(50),
});

export const syncPullQuerySchema = z.object({
  cursor: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const resolveConflictSchema = z.object({
  snapshotId: z.string().min(4).max(120),
});
