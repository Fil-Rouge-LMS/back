import { z } from 'zod';

const NAME_MAX_LENGTH = 100;

const nameField = (label: string) =>
  z
    .string({ error: `${label} doit être des caractères.` })
    .trim()
    .min(1, { error: `${label} ne peut pas être vide.` })
    .max(NAME_MAX_LENGTH, {
      error: `${label} ne peut pas dépasser ${NAME_MAX_LENGTH} caractères.`,
    });

// PATCH /users/me. The email and the password go through Better Auth
// (change-email, change-password), the image through the media module:
// any other field is refused.
export const updateProfileSchema = z
  .strictObject(
    {
      firstName: nameField('First name'),
      lastName: nameField('Last name'),
    },
    {
      error: (issue) =>
        issue.code === 'unrecognized_keys'
          ? 'This field cannot be updated.'
          : 'The request body must be a JSON object.',
    },
  )
  .partial()
  .refine((input) => Object.keys(input).length > 0, {
    error: 'No changes to save.',
    // only when the fields are valid: an unknown field already explains
    // why the request is refused
    when: (payload) => payload.issues.length === 0,
  });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
