// Lets a login end before its token expires, for example when a driver is
// disabled. Each user has a version number, and a token works only while its
// number is the current one. The numbers are saved with the users.

/**
 * @param {[string, number][]} options.versions  user id and version, for users whose version is not 0
 * @param {(userId: string) => void} options.onEnd  closes what is still open for this user
 */
export function createSessions({ tokens, versions = [], onEnd = () => {} }) {
  const current = new Map(versions);
  return {
    sign: tokens.sign,
    verify(token) {
      const user = tokens.verify(token);
      return user && (user.version ?? 0) === (current.get(user.id) ?? 0) ? user : null;
    },
    /** Every older login of this user stops working. */
    end({ id, version }) {
      current.set(id, version);
      onEnd(id);
    },
  };
}
