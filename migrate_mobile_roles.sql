-- Migration: mobile roles and permissions, and the sender of manual notifications
-- Run once on an existing bb_erp database (phpMyAdmin → SQL tab) BEFORE deploying the new code

ALTER TABLE `users`
  ADD COLUMN `mobile_role` enum('employee','ceo') NOT NULL DEFAULT 'employee' AFTER `type`,
  ADD COLUMN `permissions` varchar(255) NOT NULL DEFAULT '' AFTER `mobile_role`;

ALTER TABLE `notifications`
  ADD COLUMN `created_by` varchar(100) NOT NULL DEFAULT '' AFTER `reference_id`;
