import { createHash, randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [firstArg, countArg, outputDir] = process.argv.slice(2);
const first = Number(firstArg);
const count = Number(countArg);
if (!/^\d+$/.test(firstArg ?? '') || !/^\d+$/.test(countArg ?? '') ||
    first < 1001 || count < 1 || count > 10000 || first + count - 1 > 999999999999 ||
    !outputDir) {
  process.exitCode = 1;
  console.error('Usage: node scripts/provision-cards.mjs <first card ≥ 1001> <count 1–10000> <new directory>');
} else {
  const values = [];
  const urls = ['card_id,nfc_url'];
  for (let index = first; index < first + count; index++) {
    const cardId = `card-${index}`;
    const signature = randomBytes(32).toString('hex');
    const digest = createHash('sha256').update(signature, 'ascii').digest('hex');
    values.push(`  ('${cardId}', '${digest}')`);
    urls.push(`${cardId},https://audio.sharememori.com/?id=${cardId}&sig=${signature}`);
  }

  await mkdir(outputDir, { mode: 0o700 });
  // Create the SQL first. The sticker manifest is written only after the SQL is ready.
  await writeFile(join(outputDir, 'register.sql'),
    `INSERT INTO nfc_cards (card_id, signature_hash) VALUES\n${values.join(',\n')};\n`,
    { flag: 'wx', mode: 0o600 });
  await writeFile(join(outputDir, 'nfc-urls.csv'), urls.join('\n') + '\n',
    { flag: 'wx', mode: 0o600 });
  console.log(`Prepared ${count} new cards. Register them before writing the stickers.`);
}
