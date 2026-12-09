// Prints the tag an email is logged as, to find a member's lines: npm run log-tag -- user@example.com
// Uses LOG_HASH_SECRET from the environment, the same one the bot runs with.
import { emailTag } from './log-scrub.js';

const email = process.argv.at(2);
const secret = process.env.LOG_HASH_SECRET;
if (email === undefined || secret === undefined || secret === '') {
  console.error('Usage: LOG_HASH_SECRET=... npm run log-tag -- user@example.com');
  process.exit(1);
}
console.log(emailTag(email, secret));
