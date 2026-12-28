import { useCallback, useState } from 'react';

/**
 * Runs requests and remembers the last problem, so pages can show it.
 * attempt() returns the result, true if there is no result, or null on failure.
 */
export function useAttempt() {
  const [error, setError] = useState('');
  const attempt = useCallback(async (request) => {
    try {
      const result = await request();
      setError('');
      return result ?? true;
    } catch (requestError) {
      setError(requestError.message);
      return null;
    }
  }, []);
  return { error, setError, attempt };
}
