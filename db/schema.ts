import { boolean, integer, jsonb, pgTable, text, timestamp, uuid, varchar, decimal } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  fullName: varchar("full_name", { length: 120 }).notNull(),
  registrationNumber: varchar("registration_number", { length: 11 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});

export const uploadBatches = pgTable("upload_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 24 }).notNull().default("pending"),
  pageCount: integer("page_count").notNull().default(0),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});

export const resultMatches = pgTable("result_matches", {
  id: uuid("id").defaultRandom().primaryKey(),
  batchId: uuid("batch_id").notNull().references(() => uploadBatches.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  subjectOrCourse: varchar("subject_or_course", { length: 180 }).notNull(),
  matchedRegNo: varchar("matched_reg_no", { length: 11 }).notNull(),
  caScore: decimal("ca_score", { precision: 6, scale: 2 }),
  examScore: decimal("exam_score", { precision: 6, scale: 2 }),
  totalScore: decimal("total_score", { precision: 6, scale: 2 }),
  grade: varchar("grade", { length: 4 }).notNull(),
  creditUnit: integer("credit_unit"),
  imageClarity: varchar("image_clarity", { length: 24 }).notNull(),
  isMathValid: boolean("is_math_valid").notNull(),
  isVerified: boolean("is_verified").notNull().default(false),
  auditNote: text("audit_note").notNull(),
  imageIndex: integer("image_index").notNull(),
  sourceFilename: varchar("source_filename", { length: 255 }),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});

export const gpaSettings = pgTable("gpa_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  scale: integer("scale").notNull().default(5),
  addedCourseIds: jsonb("added_course_ids").notNull().default([]),
  courseOverrides: jsonb("course_overrides").notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});
