// Prints the tag an email is logged as, to find a member's lines. Uses LOG_HASH_SECRET from the
// environment, the same one the bot runs with.
//   In a checkout:     npm run log-tag -- user@example.com
//   In the container:  docker exec bookorbit-bot node dist/shared/log-tag.js user@example.com
import { emailTag } from './log-scrub.js';

const email = process.argv.at(2);
const secret = process.env.LOG_HASH_SECRET;
if (email === undefined || secret === undefined || secret === '') {
  process.stderr.write('Usage: LOG_HASH_SECRET=... npm run log-tag -- user@example.com\n');
  process.exit(1);
}
process.stdout.write(`${emailTag(email, secret)}\n`);
