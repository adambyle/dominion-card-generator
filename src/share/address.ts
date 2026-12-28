/** The id of the link in the address of the page: /share/<id>, or behind the # (/share#<id>) for the link of a single person, which stays out of
 *  the server's logs, and for links from before 2026-12-28. */
export const linkIn = (at: { pathname: string; hash: string }): string => /\/share\/([^/]+)\/?$/.exec(at.pathname)?.[1] ?? at.hash.slice(1);
