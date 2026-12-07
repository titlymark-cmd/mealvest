/**
 * Minimal, dependency-light migration runner.
 *
 * Usage:
 *   node scripts/migrate.js
 *
 * Reads every .sql file in /migrations in filename order, and for
 * any file not already recorded in `schema_migrations`, runs it
 * inside a transaction and records it. Safe to run repeatedly —
 * already-applied migrations are skipped.
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Client } = require("pg");

const MIGRATIONS_DIR = path.join(__dirname, "..", "migrations");

/**
 * Filename-order safety (codebase review, finding 10).
 *
 * Six historical prefixes ended up on more than one file. They are already
 * applied in production and on every existing machine, and renaming one would
 * make it run a second time, so they stay — the exact sets are pinned below so
 * that a *new* file cannot quietly join one of them.
 *
 * What is refused: any duplicate prefix whose file list is not exactly one of
 * the sets below. Two unapplied files under one number run in alphabetical order
 * rather than the order they were written, which is how a schema drifts between
 * machines.
 */
const KNOWN_PREFIX_COLLISIONS = {
  "052": ["052_daily_payouts_and_fee_breakdown.sql", "052_hotel_staff_management.sql", "052_hotel_voting.sql"],
  "053": ["053_default_menu_catalogue.sql", "053_provider_fee_amount.sql", "053_votes_visibility.sql"],
  "054": ["054_provider_fee_shortfall.sql", "054_vote_email.sql"],
  "055": ["055_order_reservations.sql", "055_provider_fee_confirmation.sql"],
  "056": ["056_fractional_payout_carry.sql", "056_votes_rls.sql"],
  "059": ["059_student_instant_withdrawals.sql", "059selfServiceSupport.sql"],
};

/**
 * Returns every duplicate-number group that is not the exact, already-shipped
 * set. Empty means the ordering is trustworthy.
 */
function findUnlistedCollisions(files, known = KNOWN_PREFIX_COLLISIONS) {
  const byPrefix = new Map();
  for (const file of files) {
    const match = /^(\d+)/.exec(file);
    if (!match) continue;
    const prefix = match[1];
    if (!byPrefix.has(prefix)) byPrefix.set(prefix, []);
    byPrefix.get(prefix).push(file);
  }

  const unlisted = [];
  for (const [prefix, group] of [...byPrefix.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (group.length < 2) continue;
    const pinned = known[prefix];
    const sameAsShipped = pinned && pinned.length === group.length && pinned.every((f, i) => f === [...group].sort()[i]);
    if (!sameAsShipped) unlisted.push({ prefix, files: group });
  }
  return unlisted;
}

function formatCollision({ prefix, files }) {
  return `  ${prefix}: ${files.join(", ")}`;
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
    process.exit(1);
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename    TEXT PRIMARY KEY,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    const applied = new Set(
      (await client.query("SELECT filename FROM schema_migrations")).rows.map((r) => r.filename)
    );

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    const unlisted = findUnlistedCollisions(files);
    if (unlisted.length > 0) {
      throw new Error(
        "Refusing to migrate: two migrations share a number prefix, so their order is not the order they were written in.\n" +
          unlisted.map(formatCollision).join("\n") +
          "\nRenumber the newer file to a prefix nothing else uses."
      );
    }

    let ranCount = 0;
    for (const file of files) {
      if (applied.has(file)) {
        console.log(`skip   ${file} (already applied)`);
        continue;
      }

      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      console.log(`apply  ${file}`);

      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
        await client.query("COMMIT");
        ranCount++;
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${file} failed: ${err.message}`);
      }
    }

    console.log(ranCount === 0 ? "Database already up to date." : `Applied ${ranCount} migration(s).`);
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { findUnlistedCollisions, KNOWN_PREFIX_COLLISIONS };
