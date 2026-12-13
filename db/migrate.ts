import { neon } from "@neondatabase/serverless";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  const sql = neon(url);
  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      full_name varchar(120) NOT NULL,
      registration_number varchar(11) NOT NULL UNIQUE,
      password_hash text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS upload_batches (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status varchar(24) NOT NULL DEFAULT 'pending',
      page_count integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`ALTER TABLE upload_batches ADD COLUMN IF NOT EXISTS error text`;
  await sql`
    CREATE TABLE IF NOT EXISTS result_matches (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      batch_id uuid NOT NULL REFERENCES upload_batches(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_or_course varchar(180) NOT NULL,
      matched_reg_no varchar(11) NOT NULL,
      ca_score decimal(6,2), exam_score decimal(6,2), total_score decimal(6,2),
      grade varchar(4) NOT NULL,
      credit_unit integer,
      image_clarity varchar(24) NOT NULL,
      is_math_valid boolean NOT NULL,
      is_verified boolean NOT NULL DEFAULT false,
      audit_note text NOT NULL,
      image_index integer NOT NULL,
      source_filename varchar(255), metadata jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS gpa_settings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      scale integer NOT NULL DEFAULT 5,
      added_course_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
      course_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  console.log("Neon migration complete");
}

main().catch(error => { console.error(error); process.exit(1); });
