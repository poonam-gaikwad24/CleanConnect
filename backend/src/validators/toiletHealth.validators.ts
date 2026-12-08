import { z } from 'zod';

// A toilet identifier is either the Toilet's own id (a UUID) or its
// public cleanConnectId (e.g. "CC-PMC-0001"). Both are letters,
// digits and hyphens only, so one pattern covers them — and rejects
// obviously malformed input with a 400 before any database work.
// A well-formed id that matches no toilet is a 404 (from
// getToiletById), which is a different, correct signal.
export const toiletIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9-]{1,64}$/, 'Invalid toilet id');

export const MAX_HEALTH_BATCH_SIZE = 50;

// GET /api/toilets/health?ids=<id>,<id>,...
// Comma-separated so it stays a simple, cache-friendly GET. Blank
// entries are dropped and duplicates collapsed before validation.
export const healthBatchQuerySchema = z.object({
  ids: z
    .string({ required_error: 'ids is required' })
    .min(1, 'ids is required')
    .transform((raw) =>
      Array.from(
        new Set(
          raw
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
        )
      )
    )
    .pipe(
      z
        .array(toiletIdSchema)
        .min(1, 'At least one toilet id is required')
        .max(MAX_HEALTH_BATCH_SIZE, `At most ${MAX_HEALTH_BATCH_SIZE} ids per request`)
    ),
});

export type HealthBatchQuery = z.infer<typeof healthBatchQuerySchema>;
