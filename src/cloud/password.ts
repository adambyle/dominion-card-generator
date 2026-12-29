// The slow part of keeping a password safe happens here, in the browser: the server only ever sees the result, and
// guessing from a stolen database costs this much for each guess.

const ROUNDS = 600_000;
export const MIN_PASSWORD = 10;

/** Fixed for good: with another name here nobody could log in any more. */
const SITE = "dominion-generator";

export async function passwordKey(name: string, password: string): Promise<string> {
  const bytes = (s: string) => new TextEncoder().encode(s);
  const key = await crypto.subtle.importKey("raw", bytes(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes(`${SITE}:${name.toLowerCase()}`), iterations: ROUNDS }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The beginnings and wholes of most common passwords that are long enough. */
const COMMON = ["password", "passw0rd", "p@ssword", "p@ssw0rd", "qwertyuiop", "qwerty", "qwertz", "azerty", "iloveyou", "letmein", "welcome", "admin", "abc123", "abcdef", "monkey", "dragon", "football", "baseball", "basketball", "superman", "batman",
  "princess", "sunshine", "starwars", "whatever", "trustno1", "1q2w3e", "q1w2e3", "1qaz2wsx", "zaq12wsx", "asdfgh", "zxcvbn", "changeme", "secret", "master", "michael", "jennifer", "computer", "internet", "dominion", "minecraft", "pokemon", "liverpool", "chocolate"];

/** What is wrong with a new password, or null. */
export function passwordProblem(password: string, name: string): string | null {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters, such as a few words.`;
  const p = password.toLowerCase(), own = name.toLowerCase(), easy = "That password is easy to guess. Use a few words instead.";
  // what is left without the common part, digits and signs
  const rest = (part: string) => p.replaceAll(part, "").replace(/[^a-z]/g, "");
  if (new Set(p).size < 5 || [...COMMON, ...(own.length > 2 ? [own] : [])].some((c) => p.includes(c) && rest(c).length < 4)) return easy;
  const step = [...p].slice(1).filter((c, i) => Math.abs(c.charCodeAt(0) - p.charCodeAt(i)) <= 1).length; // 1234567890, abcdefghij
  return step > p.length * 0.7 ? easy : null;
}
