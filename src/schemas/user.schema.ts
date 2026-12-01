import { z } from 'zod';

const NAME_MAX_LENGTH = 100;

const nameField = (label: string) =>
  z
    .string({ error: `${label} must be a string.` })
    .trim()
    .min(1, { error: `${label} cannot be empty.` })
    .max(NAME_MAX_LENGTH, {
      error: `${label} must not exceed ${NAME_MAX_LENGTH} characters.`,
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
