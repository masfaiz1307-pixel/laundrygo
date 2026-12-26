import { AppError } from '../utils/errors.js';

/**
 * Validates req[source] ('body' | 'query' | 'params') using a Zod schema
 * and replaces it with the parsed/sanitized value.
 */
export function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      return next(new AppError('Validation failed.', 400, details));
    }
    req[source] = parsed.data;
    next();
  };
}
