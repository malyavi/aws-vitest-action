// A real Vitest suite whose only test passes while a rejection nobody handles
// fails the run: Vitest exits 1 and still writes `success: true`. No stand-in
// can prove that, because the disagreement is Vitest's own.
import {expect, it} from 'vitest';

it('passes, and leaves a rejection nobody handles', () => {
  void Promise.reject(new Error('Rejected outside any test, on purpose'));
  expect(1 + 1).toBe(2);
});
