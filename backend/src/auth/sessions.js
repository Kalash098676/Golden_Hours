// Lets a login end before its token expires. Each user has a version number,
// and a token works only while its number is the current one: this ends all
// logins of a user, for example when a driver is disabled. Logging out ends
// one login by its own id. Both are saved, so they survive a restart.

/**
 * @param {[string, number][]} options.versions  user id and version, for users whose version is not 0
 * @param {{ id: string, until: Date }[]} options.ended  logins that were ended by logging out
 * @param {(userId: string) => void} options.onEnd  closes what is still open for this user
 * @param {(loginId: string) => void} options.onEndOne  closes what is still open for this login
 * @param {(entry: { id: string, until: Date }) => void} options.saveEnded
 */
export function createSessions({ tokens, versions = [], ended = [], onEnd = () => {}, onEndOne = () => {}, saveEnded = () => {} }) {
  const current = new Map(versions);
  const endedLogins = new Map(ended.map(({ id, until }) => [id, until.getTime()]));

  function verifyAny(token) {
    const user = tokens.verify(token);
    if (!user || (user.version ?? 0) !== (current.get(user.id) ?? 0) || endedLogins.has(user.loginId)) return null;
    return user;
  }
  return {
    sign: tokens.sign,
    /** Null also for a login that still has to set up its second step. It may do nothing else. */
    verify(token) {
      const user = verifyAny(token);
      return user?.mustSetUp ? null : user;
    },
    verifyAny,
    /** Every older login of this user stops working. */
    end({ id, version }) {
      current.set(id, version);
      onEnd(id);
    },
    /** Only this login stops working. */
    endOne({ loginId, expiresAt }) {
      if (!loginId) return; // from before logins had an id. It expires by itself
      for (const [id, until] of endedLogins) if (until < Date.now()) endedLogins.delete(id);
      endedLogins.set(loginId, expiresAt);
      onEndOne(loginId);
      saveEnded({ id: loginId, until: new Date(expiresAt) });
    },
    countEnded: () => endedLogins.size,
  };
}
