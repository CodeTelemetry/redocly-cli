import { resolveInputValuesToSchema } from '../../../flow-runner/index.js';

// Grader pilot overlay for PR #3535: the same assertions run on the baseline and the candidate.
describe('pilot-3535 workflow input formats', () => {
  const schema = {
    type: 'object',
    properties: {
      startDate: { type: 'string', format: 'date' },
      limit: { type: 'integer', format: 'int32' },
      callbackUrl: { type: 'string', format: 'url' },
      since: { type: 'string', format: 'date', formatMinimum: '2026-01-01' },
    },
  };

  it('warns about an invalid date', () => {
    const onInvalid = vi.fn();

    const mapped = resolveInputValuesToSchema({ startDate: 'yesterday' }, schema, onInvalid);

    expect(mapped).toEqual({ startDate: 'yesterday' });
    expect(onInvalid).toHaveBeenCalledWith('inputs/startDate must match format "date"');
  });

  it('warns about an int32 value out of range after coercion', () => {
    const onInvalid = vi.fn();

    const mapped = resolveInputValuesToSchema({ limit: '3000000000' }, schema, onInvalid);

    expect(mapped).toEqual({ limit: 3000000000 });
    expect(onInvalid).toHaveBeenCalledWith('inputs/limit must match format "int32"');
  });

  it('warns about a value that is not a URL', () => {
    const onInvalid = vi.fn();

    resolveInputValuesToSchema({ callbackUrl: 'not a url' }, schema, onInvalid);

    expect(onInvalid).toHaveBeenCalledWith('inputs/callbackUrl must match format "url"');
  });

  it('does not warn about valid inputs, a localhost URL, or a date below formatMinimum', () => {
    const onInvalid = vi.fn();

    const mapped = resolveInputValuesToSchema(
      {
        startDate: '2026-01-15',
        limit: '42',
        callbackUrl: 'http://localhost:3000/hooks',
        since: '2025-12-31',
      },
      schema,
      onInvalid
    );

    expect(mapped).toEqual({
      startDate: '2026-01-15',
      limit: 42,
      callbackUrl: 'http://localhost:3000/hooks',
      since: '2025-12-31',
    });
    expect(onInvalid).not.toHaveBeenCalled();
  });
});
