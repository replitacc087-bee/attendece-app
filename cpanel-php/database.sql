-- ScholarGate Institute Attendance Management System
-- Normalized MySQL 8.0 / MariaDB 10.6+ Schema for cPanel Shared Hosting

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS `roles` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(32) NOT NULL UNIQUE,
  `label` VARCHAR(64) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `permissions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(64) NOT NULL UNIQUE,
  `description` VARCHAR(255) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `role_permissions` (
  `role_id` INT UNSIGNED NOT NULL,
  `permission_id` INT UNSIGNED NOT NULL,
  PRIMARY KEY (`role_id`, `permission_id`),
  CONSTRAINT `fk_rp_role` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_rp_perm` FOREIGN KEY (`permission_id`) REFERENCES `permissions`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `staff_code` VARCHAR(32) UNIQUE,
  `full_name` VARCHAR(120) NOT NULL,
  `username` VARCHAR(64) NOT NULL UNIQUE,
  `email` VARCHAR(160) NOT NULL UNIQUE,
  `phone` VARCHAR(32) DEFAULT '',
  `designation` VARCHAR(100) DEFAULT 'Teacher',
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('admin', 'sub_admin', 'teacher') NOT NULL DEFAULT 'teacher',
  `whatsapp_permission` TINYINT(1) NOT NULL DEFAULT 1,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `failed_attempts` INT NOT NULL DEFAULT 0,
  `locked_until` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_users_role_active` (`role`, `is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `password_reset_tokens` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `token_hash` CHAR(64) NOT NULL UNIQUE,
  `expires_at` DATETIME NOT NULL,
  `used_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_prt_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `institute_settings` (
  `id` TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  `institute_name` VARCHAR(180) NOT NULL DEFAULT 'ScholarGate Institute',
  `logo_path` VARCHAR(255) DEFAULT NULL,
  `logo_version` INT UNSIGNED NOT NULL DEFAULT 1,
  `address` TEXT,
  `contact_number` VARCHAR(64) DEFAULT '',
  `email` VARCHAR(160) DEFAULT '',
  `website` VARCHAR(180) DEFAULT '',
  `principal_name` VARCHAR(120) DEFAULT '',
  `academic_session` VARCHAR(64) NOT NULL DEFAULT '2026-2027',
  `working_days` VARCHAR(160) NOT NULL DEFAULT 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday',
  `timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Karachi',
  `attendance_edit_hours` INT UNSIGNED NOT NULL DEFAULT 24,
  `session_timeout_minutes` INT UNSIGNED NOT NULL DEFAULT 120,
  `is_configured` TINYINT(1) NOT NULL DEFAULT 0,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `academic_sessions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(64) NOT NULL UNIQUE,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `classes` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(80) NOT NULL UNIQUE,
  `sort_order` INT UNSIGNED NOT NULL DEFAULT 1,
  `is_final_class` TINYINT(1) NOT NULL DEFAULT 0,
  `subjects` TEXT,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_classes_order` (`sort_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sections` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `class_id` INT UNSIGNED NOT NULL,
  `name` VARCHAR(32) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_class_section` (`class_id`, `name`),
  CONSTRAINT `fk_sec_class` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `teacher_class_assignments` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `teacher_id` INT UNSIGNED NOT NULL,
  `class_id` INT UNSIGNED NOT NULL,
  `section_id` INT UNSIGNED DEFAULT NULL,
  `academic_session_id` INT UNSIGNED NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_teacher_class` (`teacher_id`, `class_id`, `section_id`, `academic_session_id`),
  CONSTRAINT `fk_tca_teacher` FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tca_class` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tca_section` FOREIGN KEY (`section_id`) REFERENCES `sections`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tca_session` FOREIGN KEY (`academic_session_id`) REFERENCES `academic_sessions`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `students` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `student_code` VARCHAR(32) NOT NULL UNIQUE,
  `full_name` VARCHAR(140) NOT NULL,
  `father_name` VARCHAR(140) DEFAULT '',
  `class_id` INT UNSIGNED NOT NULL,
  `section_id` INT UNSIGNED NOT NULL,
  `roll_number` VARCHAR(32) NOT NULL,
  `admission_number` VARCHAR(64) NOT NULL UNIQUE,
  `dob` DATE DEFAULT NULL,
  `gender` VARCHAR(16) DEFAULT 'Male',
  `guardian_contact` VARCHAR(32) DEFAULT '',
  `whatsapp_number` VARCHAR(32) DEFAULT '',
  `address` TEXT,
  `admission_date` DATE NOT NULL,
  `photo_path` VARCHAR(255) DEFAULT NULL,
  `academic_session_id` INT UNSIGNED NOT NULL,
  `status` ENUM('Active', 'Inactive', 'Completed', 'Transferred') NOT NULL DEFAULT 'Active',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_students_lookup` (`class_id`, `section_id`, `academic_session_id`, `status`),
  CONSTRAINT `fk_stu_class` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`),
  CONSTRAINT `fk_stu_section` FOREIGN KEY (`section_id`) REFERENCES `sections`(`id`),
  CONSTRAINT `fk_stu_session` FOREIGN KEY (`academic_session_id`) REFERENCES `academic_sessions`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `student_class_enrollments` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `student_id` INT UNSIGNED NOT NULL,
  `class_id` INT UNSIGNED NOT NULL,
  `section_id` INT UNSIGNED NOT NULL,
  `academic_session_id` INT UNSIGNED NOT NULL,
  `roll_number` VARCHAR(32) NOT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'Active',
  `enrolled_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `ended_at` DATETIME DEFAULT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_sce_student` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sce_class` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`),
  CONSTRAINT `fk_sce_section` FOREIGN KEY (`section_id`) REFERENCES `sections`(`id`),
  CONSTRAINT `fk_sce_session` FOREIGN KEY (`academic_session_id`) REFERENCES `academic_sessions`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `student_progression_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `student_id` INT UNSIGNED NOT NULL,
  `previous_class_id` INT UNSIGNED NOT NULL,
  `previous_section_id` INT UNSIGNED NOT NULL,
  `new_class_id` INT UNSIGNED DEFAULT NULL,
  `new_section_id` INT UNSIGNED DEFAULT NULL,
  `academic_session_id` INT UNSIGNED NOT NULL,
  `promotion_date` DATE NOT NULL,
  `promotion_type` ENUM('Whole Class', 'Selected Students', 'Individual', 'Automatic Next Class', 'Final Class Completion') NOT NULL,
  `outcome_status` ENUM('Promoted', 'Completed', 'Transferred', 'Reactivated', 'Deactivated') NOT NULL,
  `performed_by` INT UNSIGNED NOT NULL,
  `notes` TEXT,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_sph_student` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sph_pclass` FOREIGN KEY (`previous_class_id`) REFERENCES `classes`(`id`),
  CONSTRAINT `fk_sph_psec` FOREIGN KEY (`previous_section_id`) REFERENCES `sections`(`id`),
  CONSTRAINT `fk_sph_nclass` FOREIGN KEY (`new_class_id`) REFERENCES `classes`(`id`),
  CONSTRAINT `fk_sph_nsec` FOREIGN KEY (`new_section_id`) REFERENCES `sections`(`id`),
  CONSTRAINT `fk_sph_session` FOREIGN KEY (`academic_session_id`) REFERENCES `academic_sessions`(`id`),
  CONSTRAINT `fk_sph_user` FOREIGN KEY (`performed_by`) REFERENCES `users`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `attendance` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `student_id` INT UNSIGNED NOT NULL,
  `class_id` INT UNSIGNED NOT NULL,
  `section_id` INT UNSIGNED NOT NULL,
  `academic_session_id` INT UNSIGNED NOT NULL,
  `attendance_date` DATE NOT NULL,
  `status` ENUM('Present', 'Absent', 'Leave', 'No Mark') NOT NULL DEFAULT 'No Mark',
  `marked_by` INT UNSIGNED NOT NULL,
  `is_finalized` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_attendance_student_date` (`student_id`, `academic_session_id`, `attendance_date`),
  INDEX `idx_att_sheet` (`attendance_date`, `class_id`, `section_id`, `academic_session_id`),
  CONSTRAINT `fk_att_student` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_att_class` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`),
  CONSTRAINT `fk_att_section` FOREIGN KEY (`section_id`) REFERENCES `sections`(`id`),
  CONSTRAINT `fk_att_session` FOREIGN KEY (`academic_session_id`) REFERENCES `academic_sessions`(`id`),
  CONSTRAINT `fk_att_user` FOREIGN KEY (`marked_by`) REFERENCES `users`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `attendance_audit_history` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `attendance_id` BIGINT UNSIGNED NOT NULL,
  `student_id` INT UNSIGNED NOT NULL,
  `attendance_date` DATE NOT NULL,
  `previous_status` VARCHAR(16) NOT NULL,
  `new_status` VARCHAR(16) NOT NULL,
  `changed_by` INT UNSIGNED NOT NULL,
  `changed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `reason` VARCHAR(255) DEFAULT '',
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_aah_att` FOREIGN KEY (`attendance_id`) REFERENCES `attendance`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_aah_stu` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_aah_user` FOREIGN KEY (`changed_by`) REFERENCES `users`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `off_days` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `title` VARCHAR(140) NOT NULL,
  `off_type` ENUM('Weekly Holiday', 'Public Holiday', 'Institute Holiday', 'Special Off Day') NOT NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `weekdays` VARCHAR(120) DEFAULT '',
  `description` TEXT,
  `created_by` INT UNSIGNED NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_offdays_range` (`start_date`, `end_date`),
  CONSTRAINT `fk_od_user` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `whatsapp_templates` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(120) NOT NULL UNIQUE,
  `body` TEXT NOT NULL,
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
  `created_by` INT UNSIGNED DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `system_activity_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED DEFAULT NULL,
  `action` VARCHAR(80) NOT NULL,
  `entity_type` VARCHAR(48) DEFAULT '',
  `entity_id` VARCHAR(64) DEFAULT '',
  `details` TEXT,
  `ip_address` VARCHAR(45) DEFAULT '',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_logs_created` (`created_at`),
  CONSTRAINT `fk_sal_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `parent_accounts` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `phone_key` VARCHAR(32) NOT NULL UNIQUE,
  `display_phone` VARCHAR(32) NOT NULL,
  `parent_name` VARCHAR(140) NOT NULL DEFAULT 'Parent / Guardian',
  `passcode_hash` VARCHAR(255) NOT NULL,
  `must_change_passcode` TINYINT(1) NOT NULL DEFAULT 1,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `failed_attempts` INT NOT NULL DEFAULT 0,
  `locked_until` DATETIME DEFAULT NULL,
  `last_login_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `parent_student_links` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `parent_id` INT UNSIGNED NOT NULL,
  `student_id` INT UNSIGNED NOT NULL,
  `source_field` VARCHAR(24) NOT NULL DEFAULT 'whatsapp',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_parent_student` (`parent_id`, `student_id`),
  CONSTRAINT `fk_psl_parent` FOREIGN KEY (`parent_id`) REFERENCES `parent_accounts`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_psl_student` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `staff_attendance_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `work_date` DATE NOT NULL,
  `check_in_time` TIME DEFAULT NULL,
  `check_out_time` TIME DEFAULT NULL,
  `status` ENUM('Present', 'Late', 'Half Day', 'Leave', 'Absent') NOT NULL DEFAULT 'Present',
  `notes` VARCHAR(255) DEFAULT '',
  `marked_by` INT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_staff_att_day` (`user_id`, `work_date`),
  INDEX `idx_staff_att_date` (`work_date`),
  CONSTRAINT `fk_staff_att_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_staff_att_marker` FOREIGN KEY (`marked_by`) REFERENCES `users`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `roles` (`name`, `label`) VALUES
  ('admin', 'Administrator'),
  ('sub_admin', 'Additional Administrator'),
  ('teacher', 'Teacher / Staff');

INSERT IGNORE INTO `institute_settings` (`id`, `institute_name`, `timezone`) VALUES
  (1, 'ScholarGate Institute', 'Asia/Karachi');

INSERT IGNORE INTO `academic_sessions` (`name`, `start_date`, `end_date`, `is_active`) VALUES
  ('2026-2027', '2026-04-01', '2027-03-31', 1);

INSERT IGNORE INTO `whatsapp_templates` (`name`, `body`, `is_default`) VALUES
  ('Daily Attendance Notice', "Dear Parent/Guardian,\n\nThis is to inform you that [Student Name], Roll No. [Roll Number], of [Class] was marked [Attendance Status] on [Date].\n\nRegards,\n[Institute Name]", 1);

SET FOREIGN_KEY_CHECKS = 1;
