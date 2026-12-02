import { z } from 'zod';

const TITLE_MAX_LENGTH = 255;

const UNKNOWN_FIELD = { error: 'Ce champ ne peut pas être modifié.' };

// Only the title is sent: the server sets courseId (from the URL) and the
// position (the new module goes last; the order has its own route).
const moduleFields = {
  title: z
    .string({ error: 'Saisissez un titre.' })
    .trim()
    .min(1, { error: 'Saisissez un titre.' })
    .max(TITLE_MAX_LENGTH, {
      error: `Le titre ne doit pas dépasser ${TITLE_MAX_LENGTH} caractères.`,
    }),
};

export const createModuleSchema = z.strictObject(moduleFields, UNKNOWN_FIELD);

// The title is the only field a manager may change, so it is required here
// too: an empty body would change nothing.
export const updateModuleSchema = z.strictObject(moduleFields, UNKNOWN_FIELD);

export type CreateModuleInput = z.output<typeof createModuleSchema>;
export type UpdateModuleInput = z.output<typeof updateModuleSchema>;
