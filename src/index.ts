// Entry point. Only runs main(); import main from ./main.js instead, so importing never starts the bot.
import { ConfigError } from './config/config.js';
import { main } from './main.js';

try {
  await main();
} catch (err) {
  if (!(err instanceof ConfigError)) throw err;
  // Plain stderr: the logger is not set up without a valid config.
  process.stderr.write(`${err.message}\n`);
  process.exitCode = 1;
}
