import type { JSONContent } from '@tiptap/core';
import { z } from 'zod';

const TITLE_MAX_LENGTH = 255;
const MAX_ESTIMATED_MINUTES = 600;

const UNKNOWN_FIELD = { error: 'Ce champ ne peut pas être modifié.' };
const INVALID_CONTENT = { error: 'Le contenu de la leçon est invalide.' };

// A Tiptap document: { type: 'doc', content: [nodes] }. Only this outer shape
// is checked, not every node: the content is stored as JSON (never HTML) and
// rendered by Tiptap, which ignores the nodes it does not know. Express limits
// a request body to 100 KB (413 beyond).
const tiptapDocument = z.looseObject(
  {
    type: z.literal('doc', INVALID_CONTENT),
    content: z
      .array(
        z.looseObject({ type: z.string(INVALID_CONTENT) }),
        INVALID_CONTENT,
      )
      .optional(),
  },
  INVALID_CONTENT,
);

// Shown as "à rédiger" until the teacher writes it.
const emptyDocument = (): JSONContent => ({ type: 'doc', content: [] });

const lessonTitle = z
  .string({ error: 'Saisissez un titre.' })
  .trim()
  .min(1, { error: 'Saisissez un titre.' })
  .max(TITLE_MAX_LENGTH, {
    error: `Le titre ne doit pas dépasser ${TITLE_MAX_LENGTH} caractères.`,
  });

const lessonContent = tiptapDocument.transform((doc) => doc as JSONContent);

// optional: the mockup has no duration field yet; null clears it
const estimatedMinutes = z
  .int({ error: 'La durée doit être un nombre entier de minutes.' })
  .min(1, { error: 'La durée doit être d’au moins 1 minute.' })
  .max(MAX_ESTIMATED_MINUTES, {
    error: `La durée ne doit pas dépasser ${MAX_ESTIMATED_MINUTES} minutes.`,
  })
  .nullable()
  .optional();

// courseId, moduleId (from the URL) and the position (the new lesson goes
// last) are set by the server.
export const createLessonSchema = z.strictObject(
  {
    title: lessonTitle,
    // optional: the course wizard may create a lesson before writing it
    content: lessonContent.default(emptyDocument),
    estimatedMinutes,
  },
  UNKNOWN_FIELD,
);

// Every field is optional, but at least one must be sent. The position has
// its own route.
export const updateLessonSchema = z
  .strictObject(
    { title: lessonTitle, content: lessonContent, estimatedMinutes },
    UNKNOWN_FIELD,
  )
  .partial()
  .refine((input) => Object.keys(input).length > 0, {
    error: 'Modifiez au moins un champ.',
  });

// Every lesson of the module, in the new order (409 when it changed).
export const reorderLessonsSchema = z.strictObject(
  {
    lessonIds: z
      .array(z.uuid({ error: 'Identifiant de leçon invalide.' }), {
        error: 'Envoyez la liste des leçons.',
      })
      .min(1, { error: 'La liste des leçons est vide.' })
      .refine((ids) => new Set(ids).size === ids.length, {
        error: 'Une leçon apparaît plusieurs fois.',
      }),
  },
  UNKNOWN_FIELD,
);

export type CreateLessonInput = z.output<typeof createLessonSchema>;
export type UpdateLessonInput = z.output<typeof updateLessonSchema>;
export type ReorderLessonsInput = z.output<typeof reorderLessonsSchema>;
