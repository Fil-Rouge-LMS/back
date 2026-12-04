import {
  catalogueQuerySchema,
  createCourseSchema,
  managedCoursesQuerySchema,
  updateCourseSchema,
} from './course.schemas.js';

const valid = {
  title: 'Premiers pas',
  theme: 'COMPUTER_BASICS',
  level: 'BEGINNER',
};

describe('createCourseSchema', () => {
  it('trims the title and turns an empty description into null', () => {
    expect(
      createCourseSchema.parse({
        ...valid,
        title: '  Premiers pas ',
        description: '  ',
      }),
    ).toEqual({ ...valid, description: null });
  });

  it.each([
    [
      'a missing title',
      { theme: 'COMPUTER_BASICS', level: 'BEGINNER' },
      'title',
    ],
    ['a blank title', { ...valid, title: '   ' }, 'title'],
    ['a title too long', { ...valid, title: 'a'.repeat(256) }, 'title'],
    ['an unknown theme', { ...valid, theme: 'COOKING' }, 'theme'],
    ['an unknown level', { ...valid, level: 'EXPERT' }, 'level'],
  ])('refuses %s', (_label, input, field) => {
    const result = createCourseSchema.safeParse(input);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual([field]);
  });

  it.each(['creatorId', 'status', 'deletedAt'])(
    'refuses %s set by the client',
    (field) => {
      const result = createCourseSchema.safeParse({ ...valid, [field]: 'x' });

      expect(result.success).toBe(false);
      expect(result.error?.issues[0].message).toBe(
        'Ce champ ne peut pas être modifié.',
      );
    },
  );
});

describe('updateCourseSchema', () => {
  it('accepts a single field', () => {
    expect(updateCourseSchema.parse({ visibility: 'PRIVATE' })).toEqual({
      visibility: 'PRIVATE',
    });
  });

  it('refuses an empty change', () => {
    expect(updateCourseSchema.safeParse({}).error?.issues[0].message).toBe(
      'Modifiez au moins un champ.',
    );
  });

  it('still refuses the status', () => {
    expect(updateCourseSchema.safeParse({ status: 'PUBLISHED' }).success).toBe(
      false,
    );
  });
});

describe('catalogueQuerySchema', () => {
  it('applies the default page and limit', () => {
    expect(catalogueQuerySchema.parse({})).toEqual({ page: 1, limit: 12 });
  });

  it('reads numbers from the query string and treats empty filters as absent', () => {
    expect(
      catalogueQuerySchema.parse({
        page: '3',
        limit: '24',
        theme: '',
        level: 'BEGINNER',
        q: '  souris ',
      }),
    ).toEqual({ page: 3, limit: 24, level: 'BEGINNER', q: 'souris' });
  });

  it.each([
    ['page', { page: '0' }],
    ['page', { page: '1.5' }],
    ['page', { page: 'abc' }],
    ['limit', { limit: '51' }],
    ['theme', { theme: 'COOKING' }],
    ['level', { level: ['BEGINNER', 'ADVANCED'] }],
  ])('refuses an invalid %s', (field, query) => {
    const result = catalogueQuerySchema.safeParse(query);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual([field]);
  });
});

describe('managedCoursesQuerySchema', () => {
  it('applies the default page and limit', () => {
    expect(managedCoursesQuerySchema.parse({})).toEqual({ page: 1, limit: 10 });
  });

  it('reads the status, the page and the limit, and treats an empty status as absent', () => {
    expect(
      managedCoursesQuerySchema.parse({
        status: 'DRAFT',
        page: '2',
        limit: '20',
      }),
    ).toEqual({ status: 'DRAFT', page: 2, limit: 20 });
    expect(managedCoursesQuerySchema.parse({ status: '' })).toEqual({
      page: 1,
      limit: 10,
    });
  });

  it.each([
    ['status', { status: 'ARCHIVED' }],
    ['status', { status: 'draft' }],
    ['page', { page: '0' }],
    ['limit', { limit: '0' }],
    ['limit', { limit: '51' }],
  ])('refuses an invalid %s', (field, query) => {
    const result = managedCoursesQuerySchema.safeParse(query);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual([field]);
  });
});
