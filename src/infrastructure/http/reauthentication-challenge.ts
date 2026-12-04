import { isUpstreamProblem } from '../../problems/upstream-problem.js';

/**
 * Resolves the session's current confirmation methods only after Identity refuses a guarded
 * write. A refreshed session or a failed lookup keeps the original refusal and never replays
 * the write.
 */
export async function withCurrentReauthenticationMethods<TResult>(
  write: () => Promise<TResult>,
  readRecentAuthentication: () => Promise<unknown>,
): Promise<TResult> {
  try {
    return await write();
  } catch (error) {
    if (!isUpstreamProblem(error, 403, 'auth.reauthentication-required')) {
      throw error;
    }

    try {
      await readRecentAuthentication();
    } catch (lookupError) {
      if (
        isUpstreamProblem(lookupError, 403, 'auth.reauthentication-required') ||
        isUpstreamProblem(lookupError, 404, 'session.not-found')
      ) {
        throw lookupError;
      }
    }
    throw error;
  }
}
