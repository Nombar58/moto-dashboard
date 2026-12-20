ALTER TABLE `cold_cabinets` ADD COLUMN `zone_count` INTEGER NOT NULL DEFAULT 6;
ALTER TABLE `cold_put_aways` ADD COLUMN `zone_code` VARCHAR(16) NULL;
ALTER TABLE `requisition_issues` ADD COLUMN `zone_code` VARCHAR(16) NULL;
ALTER TABLE `requisition_returns` ADD COLUMN `zone_code` VARCHAR(16) NULL;

CREATE INDEX `cold_put_aways_cabinet_code_zone_code_idx` ON `cold_put_aways`(`cabinet_code`, `zone_code`);
CREATE INDEX `requisition_issues_cabinet_code_zone_code_idx` ON `requisition_issues`(`cabinet_code`, `zone_code`);
CREATE INDEX `requisition_returns_cabinet_code_zone_code_idx` ON `requisition_returns`(`cabinet_code`, `zone_code`);

UPDATE `cold_cabinets` SET `zone_count` = 6 WHERE `code` IN ('CS-001', 'CS-002');
UPDATE `cold_cabinets` SET `zone_count` = 12 WHERE `code` = 'CS-003';
