// Which area this page shows. The server knows it from the login. Only an admin can choose another one, so for
// everybody else the server ignores what is sent from here.

const KEY = 'goldenhour.area';
let chosen = null;
try { chosen = sessionStorage.getItem(KEY); } catch { /* only for this page then */ }

export const getChosenArea = () => chosen;

/** @param {string | null} id  null: the own area */
export function chooseArea(id) {
  chosen = id;
  try {
    if (id) sessionStorage.setItem(KEY, id);
    else sessionStorage.removeItem(KEY);
  } catch { /* only for this page then */ }
}
