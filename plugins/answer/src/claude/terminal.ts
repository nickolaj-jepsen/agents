/**
 * The digits a terminal card takes: a row answers by its place on screen, as its letter does.
 */

/**
 * The digits that answer a row by its place on screen, so a keyboard-driven client can take a
 * number the reply never prints. The first nine rows take one each; the tenth on takes none.
 * The band binds them; `keyAction` in the core says which row each one picks.
 */
export const POSITIONS = "123456789";
