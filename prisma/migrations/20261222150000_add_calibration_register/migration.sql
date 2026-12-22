-- CreateTable
CREATE TABLE `calibration_instruments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `instrument_name` VARCHAR(160) NOT NULL,
    `location` VARCHAR(160) NOT NULL,
    `serial_no` VARCHAR(100) NOT NULL,
    `frequency_label` VARCHAR(64) NOT NULL,
    `frequency_months` INTEGER NULL,
    `schedule_type` ENUM('DATE', 'TEXT') NOT NULL DEFAULT 'DATE',
    `last_calibrated_at` DATETIME(0) NULL,
    `next_due_at` DATETIME(0) NULL,
    `last_calibrated_text` VARCHAR(120) NULL,
    `next_due_text` VARCHAR(120) NULL,
    `note` TEXT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) ON UPDATE CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `calibration_instruments_serial_no_key`(`serial_no`),
    INDEX `calibration_instruments_sort_order_id_idx`(`sort_order`, `id`),
    INDEX `calibration_instruments_next_due_at_idx`(`next_due_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `calibration_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `instrument_id` INTEGER NOT NULL,
    `calibrated_at` DATETIME(0) NOT NULL,
    `next_due_at` DATETIME(0) NULL,
    `result` ENUM('PASS', 'FAIL') NOT NULL DEFAULT 'PASS',
    `certificate_no` VARCHAR(100) NULL,
    `calibrated_by` VARCHAR(160) NULL,
    `note` TEXT NULL,
    `recorded_by_user_id` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `calibration_logs_instrument_id_calibrated_at_idx`(`instrument_id`, `calibrated_at`),
    INDEX `calibration_logs_recorded_by_user_id_idx`(`recorded_by_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `calibration_logs` ADD CONSTRAINT `calibration_logs_instrument_id_fkey` FOREIGN KEY (`instrument_id`) REFERENCES `calibration_instruments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `calibration_logs` ADD CONSTRAINT `calibration_logs_recorded_by_user_id_fkey` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed initial 8 instruments from FM-MNT-004 (idempotent)
INSERT IGNORE INTO `calibration_instruments`
    (`sort_order`, `instrument_name`, `location`, `serial_no`, `frequency_label`, `frequency_months`, `schedule_type`, `last_calibrated_at`, `next_due_at`, `last_calibrated_text`, `next_due_text`, `active`, `created_at`, `updated_at`)
VALUES
    (1, 'เครื่องชั่ง 1.5 ตัน', 'จุดรับวัตถุดิบ', '0-012804-1-1012-000112-69', '1 ปี', 12, 'DATE', '2026-04-01 00:00:00', '2027-04-01 00:00:00', NULL, NULL, true, CURRENT_TIMESTAMP(0), CURRENT_TIMESTAMP(0)),
    (2, 'Moisture Analyzer', 'ห้องแลป QC', 'P1081508', '1 ปี', 12, 'DATE', '2026-03-11 00:00:00', '2027-03-11 00:00:00', NULL, NULL, true, CURRENT_TIMESTAMP(0), CURRENT_TIMESTAMP(0)),
    (3, 'Electronic Balance', 'ห้องแลป QC', '202106742', '1 ปี', 12, 'DATE', '2026-03-21 00:00:00', '2027-03-21 00:00:00', NULL, NULL, true, CURRENT_TIMESTAMP(0), CURRENT_TIMESTAMP(0)),
    (4, 'Thermometer', 'ผลิต', 'GA-003', '1 ปี', 12, 'DATE', '2026-06-30 00:00:00', '2027-06-30 00:00:00', NULL, NULL, true, CURRENT_TIMESTAMP(0), CURRENT_TIMESTAMP(0)),
    (5, 'Vacuum Gauge', 'หม้อเจียวสุญญากาศ', 'GA-002', '1 ปี', 12, 'DATE', '2026-06-30 00:00:00', '2027-06-30 00:00:00', NULL, NULL, true, CURRENT_TIMESTAMP(0), CURRENT_TIMESTAMP(0)),
    (6, 'Pressure Gauge', 'Hot Oil Boiler', 'GA-004', '1 ปี', 12, 'DATE', '2026-06-30 00:00:00', '2027-06-30 00:00:00', NULL, NULL, true, CURRENT_TIMESTAMP(0), CURRENT_TIMESTAMP(0)),
    (7, 'นาฬิกาจับเวลา', 'จุดเจียวสุญญากาศ', 'TM-001', 'ทุกเดือน', 1, 'TEXT', NULL, NULL, 'สัปดาห์แรกของเดือน', 'สัปดาห์แรกของเดือน', true, CURRENT_TIMESTAMP(0), CURRENT_TIMESTAMP(0)),
    (8, 'นาฬิกาจับเวลา', 'จุดกรองไขมัน', 'TM-002', 'ทุกเดือน', 1, 'TEXT', NULL, NULL, 'สัปดาห์แรกของเดือน', 'สัปดาห์แรกของเดือน', true, CURRENT_TIMESTAMP(0), CURRENT_TIMESTAMP(0));

-- Seed initial baseline calibration_logs for DATE instruments (only if no log exists yet)
INSERT INTO `calibration_logs`
    (`instrument_id`, `calibrated_at`, `next_due_at`, `result`, `note`, `created_at`)
SELECT
    ci.`id`,
    ci.`last_calibrated_at`,
    ci.`next_due_at`,
    'PASS',
    'Initial baseline from FM-MNT-004',
    CURRENT_TIMESTAMP(0)
FROM `calibration_instruments` ci
WHERE ci.`schedule_type` = 'DATE'
  AND ci.`last_calibrated_at` IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM `calibration_logs` cl WHERE cl.`instrument_id` = ci.`id`
  );
