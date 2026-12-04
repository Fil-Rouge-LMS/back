import { z } from 'zod';
import {
  levelEnum,
  themeEnum,
  visibilityEnum,
} from '../db/schema/catalogue.js';

const TITLE_MAX_LENGTH = 255;
const DESCRIPTION_MAX_LENGTH = 5000;

// Fields a manager may set. Anything else (creatorId, status, deletedAt...)
// is refused: the server sets them.
const courseFields = {
  title: z
    .string({ error: 'Saisissez un titre.' })
    .trim()
    .min(1, { error: 'Saisissez un titre.' })
    .max(TITLE_MAX_LENGTH, {
      error: `Le titre ne doit pas dépasser ${TITLE_MAX_LENGTH} caractères.`,
    }),
  // an empty description is stored as null
  description: z
    .string({ error: 'La description doit être un texte.' })
    .trim()
    .max(DESCRIPTION_MAX_LENGTH, {
      error: `La description ne doit pas dépasser ${DESCRIPTION_MAX_LENGTH} caractères.`,
    })
    .transform((value) => value || null)
    .nullable()
    .optional(),
  theme: z.enum(themeEnum.enumValues, { error: 'Choisissez une thématique.' }),
  level: z.enum(levelEnum.enumValues, { error: 'Choisissez un niveau.' }),
  visibility: z
    .enum(visibilityEnum.enumValues, { error: 'Choisissez une visibilité.' })
    .optional(),
};

const UNKNOWN_FIELD = { error: 'Ce champ ne peut pas être modifié.' };

export const createCourseSchema = z.strictObject(courseFields, UNKNOWN_FIELD);

export const updateCourseSchema = z
  .strictObject(courseFields, UNKNOWN_FIELD)
  .partial()
  .refine((input) => Object.keys(input).length > 0, {
    error: 'Modifiez au moins un champ.',
  });

export type CreateCourseInput = z.output<typeof createCourseSchema>;
export type UpdateCourseInput = z.output<typeof updateCourseSchema>;

// Query strings of the course lists. An empty parameter (?theme=) counts as
// absent, so that the front can always send every filter.
const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

export const CATALOGUE_DEFAULT_LIMIT = 12;
export const MANAGED_COURSES_DEFAULT_LIMIT = 10;
export const MAX_PAGE_LIMIT = 50;
const SEARCH_MAX_LENGTH = 100;

const PAGE_ERROR = 'La page doit être un nombre entier positif.';
const LIMIT_ERROR = `La limite doit être comprise entre 1 et ${MAX_PAGE_LIMIT}.`;

const pageParam = () =>
  z.preprocess(
    emptyToUndefined,
    z.coerce
      .number({ error: PAGE_ERROR })
      .int({ error: PAGE_ERROR })
      .min(1, { error: PAGE_ERROR })
      .default(1),
  );

// Each list has its own default size; the client may ask for another one.
const limitParam = (defaultLimit: number) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce
      .number({ error: LIMIT_ERROR })
      .int({ error: LIMIT_ERROR })
      .min(1, { error: LIMIT_ERROR })
      .max(MAX_PAGE_LIMIT, { error: LIMIT_ERROR })
      .default(defaultLimit),
  );

export const catalogueQuerySchema = z.object({
  theme: z.preprocess(
    emptyToUndefined,
    z.enum(themeEnum.enumValues, { error: 'Thématique inconnue.' }).optional(),
  ),
  level: z.preprocess(
    emptyToUndefined,
    z.enum(levelEnum.enumValues, { error: 'Niveau inconnu.' }).optional(),
  ),
  q: z.preprocess(
    emptyToUndefined,
    z
      .string({ error: 'La recherche doit être un texte.' })
      .trim()
      .max(SEARCH_MAX_LENGTH, {
        error: `La recherche ne doit pas dépasser ${SEARCH_MAX_LENGTH} caractères.`,
      })
      .transform((value) => value || undefined)
      .optional(),
  ),
  page: pageParam(),
  limit: limitParam(CATALOGUE_DEFAULT_LIMIT),
});

export type CatalogueQuery = z.output<typeof catalogueQuerySchema>;

// Courses of their managers (GET /catalogue/courses/mine). Archived courses
// are never listed, so the status filter only offers drafts and published.
export const MANAGED_COURSE_STATUSES = ['DRAFT', 'PUBLISHED'] as const;

export const managedCoursesQuerySchema = z.object({
  status: z.preprocess(
    emptyToUndefined,
    z.enum(MANAGED_COURSE_STATUSES, { error: 'Statut inconnu.' }).optional(),
  ),
  page: pageParam(),
  limit: limitParam(MANAGED_COURSES_DEFAULT_LIMIT),
});

export type ManagedCoursesQuery = z.output<typeof managedCoursesQuerySchema>;
