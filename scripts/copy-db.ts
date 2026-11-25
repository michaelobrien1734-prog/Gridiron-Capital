/**
 * Copy every table from one Postgres database to another (e.g. this computer → Neon/Supabase).
 *
 *   SOURCE_DATABASE_URL=postgres://...local...  TARGET_DATABASE_URL=postgres://...hosted...  npx tsx scripts/copy-db.ts
 *
 * The target must already have the schema (run `npx prisma migrate deploy` against it first) and be
 * empty: the script refuses to touch a target that has data, so it can't overwrite anything.
 * Tables are copied parents-first so foreign keys are satisfied.
 */
import "dotenv/config";
import pg from "pg";

const BATCH = 2000;

async function main() {
  const source = process.env.SOURCE_DATABASE_URL;
  const target = process.env.TARGET_DATABASE_URL;
  if (!source || !target) throw new Error("Set SOURCE_DATABASE_URL and TARGET_DATABASE_URL.");
  if (source === target) throw new Error("Source and target are the same database.");
  const src = new pg.Client({ connectionString: source });
  const dst = new pg.Client({ connectionString: target, ssl: /localhost|127\.0\.0\.1/.test(target) ? undefined : { rejectUnauthorized: false } });
  await src.connect();
  await dst.connect();

  const tables = (
    await src.query<{ t: string }>(`select tablename t from pg_tables where schemaname = 'public' and tablename <> '_prisma_migrations'`)
  ).rows.map((r) => r.t);

  // Parents before children.
  const deps = (
    await src.query<{ child: string; parent: string }>(`
      select c.relname child, p.relname parent from pg_constraint k
      join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid
      where k.contype = 'f' and c.relname <> p.relname`)
  ).rows;
  const ordered: string[] = [];
  const visit = (t: string, seen = new Set<string>()) => {
    if (ordered.includes(t) || seen.has(t)) return;
    seen.add(t);
    deps.filter((d) => d.child === t).forEach((d) => visit(d.parent, seen));
    ordered.push(t);
  };
  tables.forEach((t) => visit(t));

  // Safety: never write into a target that already has data.
  for (const t of ordered) {
    const exists = await dst.query(`select to_regclass($1) r`, [`public."${t}"`]);
    if (!exists.rows[0].r) throw new Error(`Target is missing table "${t}". Run: npx prisma migrate deploy (with DATABASE_URL set to the target).`);
    const n = await dst.query(`select count(*)::int n from "${t}"`);
    if (n.rows[0].n > 0) throw new Error(`Target table "${t}" already has ${n.rows[0].n} rows. Refusing to copy into a non-empty database.`);
  }

  for (const t of ordered) {
    const total = (await src.query(`select count(*)::int n from "${t}"`)).rows[0].n as number;
    let done = 0;
    const cursorRows = async (offset: number) =>
      (await src.query(`select coalesce(json_agg(x), '[]') j from (select * from "${t}" order by ctid limit ${BATCH} offset ${offset}) x`)).rows[0].j as unknown[];
    while (done < total) {
      const rows = await cursorRows(done);
      if (!rows.length) break;
      await dst.query(`insert into "${t}" select * from json_populate_recordset(null::"${t}", $1::json)`, [JSON.stringify(rows)]);
      done += rows.length;
      process.stdout.write(`\r${t}: ${done}/${total}   `);
    }
    process.stdout.write(`\r${t}: ${done}/${total} ✓\n`);
  }
  await src.end();
  await dst.end();
  console.log("Copy complete.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
