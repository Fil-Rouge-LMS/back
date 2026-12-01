import { z } from 'zod';

// Rule 5: PNG, JPG or WebP images, 5 MB maximum.
export const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

// MIME type -> file extension used in the storage key.
export const IMAGE_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
} as const;

export type ImageContentType = keyof typeof IMAGE_EXTENSIONS;

const contentTypes = Object.keys(IMAGE_EXTENSIONS) as [
  ImageContentType,
  ...ImageContentType[],
];

// Messages are shown to users: in French.
export const uploadUrlRequestSchema = z.object({
  contentType: z.enum(contentTypes, {
    error: 'Format non accepté : PNG, JPG ou WebP uniquement.',
  }),
  size: z
    .number({ error: 'La taille du fichier est obligatoire.' })
    .int({ error: 'La taille du fichier est invalide.' })
    .positive({ error: 'Le fichier est vide.' })
    .max(MAX_IMAGE_SIZE, { error: "L'image ne doit pas dépasser 5 Mo." }),
});

export type UploadUrlRequest = z.infer<typeof uploadUrlRequestSchema>;

// Exactly the keys built by MediaService.createUploadUrl: a client cannot
// register any other file of the bucket.
const STORAGE_KEY_PATTERN =
  /^images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/;

export const registerImageRequestSchema = z.object({
  key: z
    .string({ error: "La clé de l'image est obligatoire." })
    .regex(STORAGE_KEY_PATTERN, { error: "La clé de l'image est invalide." }),
  // Required: a screen reader reads this text instead of the image.
  alt: z
    .string({ error: 'Le texte alternatif est obligatoire.' })
    .trim()
    .min(1, { error: 'Le texte alternatif est obligatoire.' })
    .max(255, {
      error: 'Le texte alternatif ne doit pas dépasser 255 caractères.',
    }),
  // Set for an image inserted in a lesson, absent for a cover image.
  lessonId: z
    .uuid({ error: "L'identifiant de la leçon est invalide." })
    .optional(),
});

export type RegisterImageRequest = z.infer<typeof registerImageRequestSchema>;
