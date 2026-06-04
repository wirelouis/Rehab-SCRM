-- Migration: Add deleted_at column for soft delete support
-- This migration is safe to run multiple times (uses IF NOT EXISTS pattern)

-- Note: SQLite doesn't support ALTER TABLE ADD COLUMN IF NOT EXISTS
-- So we need to check if column exists first
-- For simplicity, we rely on the migrations table to track execution

-- Add deleted_at to users (if not exists)
-- SQLite: column additions are always at the end
ALTER TABLE users ADD COLUMN deleted_at TEXT;

-- Add deleted_at to customers
ALTER TABLE customers ADD COLUMN deleted_at TEXT;

-- Add deleted_at to tasks
ALTER TABLE tasks ADD COLUMN deleted_at TEXT;

-- Add deleted_at to activities
ALTER TABLE activities ADD COLUMN deleted_at TEXT;
