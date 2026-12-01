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
