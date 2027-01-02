/** What an admin reads about the forbidden turns on a map. Empty: nothing is known, or there are none. */
export function describeTurnRules(rules) {
  if (!rules) return '';
  const left = rules.viaWay + rules.timed + rules.other + rules.incomplete;
  if (rules.used + left === 0) return ' No turn rules in OpenStreetMap.';
  return ` Turn rules used: ${rules.used}.${left > 0 ? ` Not used: ${left}${rules.viaWay > 0 ? `, ${rules.viaWay} of them over several roads` : ''}.` : ''}`;
}
