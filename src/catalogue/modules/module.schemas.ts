import { z } from 'zod';

const TITLE_MAX_LENGTH = 255;

const UNKNOWN_FIELD = { error: 'Ce champ ne peut pas être modifié.' };

// Only the title is sent: the server sets courseId (from the URL) and the
// position (the new module goes last).
export const createModuleSchema = z.strictObject(
  {
    title: z
      .string({ error: 'Saisissez un titre.' })
      .trim()
      .min(1, { error: 'Saisissez un titre.' })
      .max(TITLE_MAX_LENGTH, {
        error: `Le titre ne doit pas dépasser ${TITLE_MAX_LENGTH} caractères.`,
      }),
  },
  UNKNOWN_FIELD,
);

export type CreateModuleInput = z.output<typeof createModuleSchema>;
