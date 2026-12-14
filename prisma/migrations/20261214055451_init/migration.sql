-- CreateTable
CREATE TABLE `users` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `email` VARCHAR(191) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `full_name` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(64) NULL,
    `avatar_url` VARCHAR(500) NULL,
    `role` ENUM('SUPER_ADMIN', 'EXECUTIVE', 'PLANNER', 'PURCHASE', 'STORE', 'PRODUCTION', 'QA') NOT NULL,
    `department` VARCHAR(50) NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE', 'DELETED') NOT NULL DEFAULT 'ACTIVE',
    `must_change_password` BOOLEAN NOT NULL DEFAULT true,
    `token_version` INTEGER NOT NULL DEFAULT 1,
    `last_login_at` DATETIME(0) NULL,
    `created_by` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,
    `deleted_at` DATETIME(0) NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    INDEX `users_role_status_idx`(`role`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `password_reset_requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `requested_email` VARCHAR(191) NOT NULL,
    `status` ENUM('PENDING', 'COMPLETED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `resolved_by` INTEGER NULL,
    `resolved_at` DATETIME(0) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `password_reset_requests_user_id_status_idx`(`user_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NULL,
    `action` ENUM('CREATE', 'UPDATE', 'DELETE', 'RESET_PASSWORD', 'CHANGE_PASSWORD', 'LOGIN') NOT NULL,
    `entity_type` VARCHAR(64) NOT NULL,
    `entity_id` VARCHAR(100) NOT NULL,
    `before_json` JSON NULL,
    `after_json` JSON NULL,
    `reason` TEXT NULL,
    `ip_address` VARCHAR(64) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `audit_logs_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    INDEX `audit_logs_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `document_sequences` (
    `prefix_date` VARCHAR(32) NOT NULL,
    `last_seq` INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY (`prefix_date`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `suppliers` (
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `tax_id` VARCHAR(32) NULL,
    `contact_name` VARCHAR(191) NULL,
    `phone` VARCHAR(64) NULL,
    `email` VARCHAR(191) NULL,
    `address` TEXT NULL,
    `province` VARCHAR(100) NULL,
    `buyer_name` VARCHAR(191) NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    `aliases` TEXT NULL,

    PRIMARY KEY (`code`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customers` (
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `tax_id` VARCHAR(32) NULL,
    `contact_name` VARCHAR(191) NULL,
    `phone` VARCHAR(64) NULL,
    `email` VARCHAR(191) NULL,
    `address` TEXT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',

    PRIMARY KEY (`code`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `raw_materials` (
    `sku` VARCHAR(32) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `category` VARCHAR(64) NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',

    PRIMARY KEY (`sku`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `products` (
    `sku` VARCHAR(32) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',

    PRIMARY KEY (`sku`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tanks` (
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `capacity_kg` DECIMAL(12, 3) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    PRIMARY KEY (`code`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `packaging_types` (
    `code` ENUM('DRUM', 'IBC', 'TANK_CAR') NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `unit` VARCHAR(32) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    PRIMARY KEY (`code`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cold_cabinets` (
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `room` VARCHAR(100) NOT NULL,
    `min_temp_c` DECIMAL(5, 2) NOT NULL,
    `max_temp_c` DECIMAL(5, 2) NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',

    PRIMARY KEY (`code`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `qa_specs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `spec_code` VARCHAR(32) NOT NULL,
    `spec_version` INTEGER NOT NULL,
    `stage` ENUM('POST_PRODUCTION', 'POST_CONSOLIDATION', 'CRACKLING') NOT NULL,
    `max_ffa_pct` DECIMAL(5, 2) NULL,
    `max_mc_pct` DECIMAL(5, 2) NULL,
    `max_moisture_pct` DECIMAL(5, 2) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `qa_specs_spec_code_spec_version_key`(`spec_code`, `spec_version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `production_plans` (
    `plan_no` VARCHAR(32) NOT NULL,
    `plan_date` DATETIME(0) NOT NULL,
    `target_yield_pct` DECIMAL(5, 2) NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
    `note` TEXT NULL,
    `created_by` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `production_plans_plan_date_idx`(`plan_date`),
    PRIMARY KEY (`plan_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `production_plan_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plan_no` VARCHAR(32) NOT NULL,
    `so_number` VARCHAR(32) NOT NULL,
    `target_delivery_date` DATETIME(0) NOT NULL,
    `planned_batch_date` DATETIME(0) NOT NULL,
    `needed_oil_kg` DECIMAL(12, 3) NOT NULL,
    `planned_rm_kg` DECIMAL(12, 3) NOT NULL,
    `linked_batch_no` VARCHAR(32) NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'PLANNED',

    INDEX `production_plan_items_plan_no_idx`(`plan_no`),
    INDEX `production_plan_items_so_number_idx`(`so_number`),
    INDEX `production_plan_items_linked_batch_no_idx`(`linked_batch_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rm_procurement_plans` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plan_no` VARCHAR(32) NOT NULL,
    `raw_material_sku` VARCHAR(32) NOT NULL,
    `supplier_code` VARCHAR(32) NULL,
    `expected_arrival_date` DATETIME(0) NOT NULL,
    `planned_kg` DECIMAL(12, 3) NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'PLANNED',
    `linked_receiving_no` VARCHAR(32) NULL,

    INDEX `rm_procurement_plans_plan_no_idx`(`plan_no`),
    INDEX `rm_procurement_plans_raw_material_sku_idx`(`raw_material_sku`),
    INDEX `rm_procurement_plans_supplier_code_idx`(`supplier_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `receivings` (
    `lot_no` VARCHAR(32) NOT NULL,
    `receiving_no` VARCHAR(32) NOT NULL,
    `received_at` DATETIME(0) NOT NULL,
    `raw_material_sku` VARCHAR(32) NOT NULL,
    `vehicle_no` VARCHAR(64) NULL,
    `gross_kg` DECIMAL(12, 3) NOT NULL,
    `tare_kg` DECIMAL(12, 3) NOT NULL DEFAULT 0,
    `net_kg` DECIMAL(12, 3) NOT NULL,
    `remaining_kg` DECIMAL(12, 3) NOT NULL,
    `note` TEXT NULL,
    `created_by` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `receivings_raw_material_sku_received_at_lot_no_idx`(`raw_material_sku`, `received_at`, `lot_no`),
    INDEX `receivings_receiving_no_idx`(`receiving_no`),
    PRIMARY KEY (`lot_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `receiving_suppliers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `lot_no` VARCHAR(32) NOT NULL,
    `supplier_code` VARCHAR(32) NOT NULL,
    `billed_kg` DECIMAL(12, 3) NOT NULL,
    `unit_price` DECIMAL(12, 4) NOT NULL,

    INDEX `receiving_suppliers_lot_no_idx`(`lot_no`),
    INDEX `receiving_suppliers_supplier_code_idx`(`supplier_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cold_put_aways` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `at` DATETIME(0) NOT NULL,
    `lot_no` VARCHAR(32) NOT NULL,
    `cabinet_code` VARCHAR(32) NOT NULL,
    `kg` DECIMAL(12, 3) NOT NULL,

    INDEX `cold_put_aways_lot_no_idx`(`lot_no`),
    INDEX `cold_put_aways_cabinet_code_idx`(`cabinet_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `requisitions` (
    `requisition_no` VARCHAR(32) NOT NULL,
    `requested_at` DATETIME(0) NOT NULL,
    `needed_at` DATETIME(0) NOT NULL,
    `raw_material_sku` VARCHAR(32) NOT NULL,
    `kg` DECIMAL(12, 3) NOT NULL,
    `note` TEXT NULL,
    `created_by` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `requisitions_raw_material_sku_idx`(`raw_material_sku`),
    INDEX `requisitions_needed_at_idx`(`needed_at`),
    PRIMARY KEY (`requisition_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `requisition_issues` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `requisition_no` VARCHAR(32) NOT NULL,
    `round` INTEGER NOT NULL,
    `issued_at` DATETIME(0) NOT NULL,
    `lot_no` VARCHAR(32) NOT NULL,
    `cabinet_code` VARCHAR(32) NOT NULL,
    `kg` DECIMAL(12, 3) NOT NULL,

    INDEX `requisition_issues_lot_no_idx`(`lot_no`),
    INDEX `requisition_issues_cabinet_code_idx`(`cabinet_code`),
    UNIQUE INDEX `requisition_issues_requisition_no_round_key`(`requisition_no`, `round`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `requisition_returns` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `requisition_no` VARCHAR(32) NOT NULL,
    `at` DATETIME(0) NOT NULL,
    `lot_no` VARCHAR(32) NOT NULL,
    `cabinet_code` VARCHAR(32) NOT NULL,
    `kg` DECIMAL(12, 3) NOT NULL,

    INDEX `requisition_returns_requisition_no_idx`(`requisition_no`),
    INDEX `requisition_returns_lot_no_idx`(`lot_no`),
    INDEX `requisition_returns_cabinet_code_idx`(`cabinet_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `batches` (
    `batch_no` VARCHAR(32) NOT NULL,
    `batch_date` DATETIME(0) NOT NULL,
    `batch_type` ENUM('NORMAL', 'BOMB') NOT NULL DEFAULT 'NORMAL',
    `requisition_no` VARCHAR(32) NOT NULL,
    `hot_oil_temp_c` DECIMAL(6, 2) NULL,
    `rendering_temp_c` DECIMAL(6, 2) NULL,
    `source` ENUM('HISTORICAL', 'UNFILTERED_BATCH', 'LOT', 'PURCHASED_OIL', 'UNKNOWN') NOT NULL,
    `ref` VARCHAR(191) NULL,
    `tank_code` VARCHAR(32) NULL,
    `initial_oil_kg` DECIMAL(12, 3) NOT NULL DEFAULT 0,
    `started_at` DATETIME(0) NULL,
    `ended_at` DATETIME(0) NULL,
    `is_backdated` BOOLEAN NOT NULL DEFAULT false,
    `recorded_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `note` TEXT NULL,
    `created_by` INTEGER NULL,

    UNIQUE INDEX `batches_requisition_no_key`(`requisition_no`),
    INDEX `batches_batch_date_idx`(`batch_date`),
    INDEX `batches_tank_code_idx`(`tank_code`),
    PRIMARY KEY (`batch_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `finish_goods` (
    `batch_no` VARCHAR(32) NOT NULL,
    `started_at` DATETIME(0) NOT NULL,
    `ended_at` DATETIME(0) NOT NULL,
    `oil_kg` DECIMAL(12, 3) NOT NULL,
    `crackling_kg` DECIMAL(12, 3) NOT NULL,

    PRIMARY KEY (`batch_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crackling_lots` (
    `ck_lot_no` VARCHAR(32) NOT NULL,
    `collected_at` DATETIME(0) NOT NULL,
    `product_sku` VARCHAR(32) NOT NULL,
    `remaining_kg` DECIMAL(12, 3) NOT NULL,

    INDEX `crackling_lots_collected_at_idx`(`collected_at`),
    INDEX `crackling_lots_product_sku_idx`(`product_sku`),
    PRIMARY KEY (`ck_lot_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crackling_sources` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ck_lot_no` VARCHAR(32) NOT NULL,
    `batch_no` VARCHAR(32) NOT NULL,
    `kg` DECIMAL(12, 3) NOT NULL,

    INDEX `crackling_sources_ck_lot_no_idx`(`ck_lot_no`),
    INDEX `crackling_sources_batch_no_idx`(`batch_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `qa_inspections` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `lot_no` VARCHAR(32) NOT NULL,
    `stage` ENUM('POST_PRODUCTION', 'POST_CONSOLIDATION', 'CRACKLING') NOT NULL,
    `inspected_at` DATETIME(0) NOT NULL,
    `spec_code` VARCHAR(32) NOT NULL,
    `spec_version` INTEGER NOT NULL DEFAULT 1,
    `ffa_pct` DECIMAL(5, 2) NULL,
    `mc_pct` DECIMAL(5, 2) NULL,
    `moisture_pct` DECIMAL(5, 2) NULL,
    `result` ENUM('PASS', 'FAIL') NOT NULL,
    `retest_of_id` INTEGER NULL,
    `inspector_id` INTEGER NULL,

    INDEX `qa_inspections_lot_no_stage_idx`(`lot_no`, `stage`),
    INDEX `qa_inspections_retest_of_id_idx`(`retest_of_id`),
    INDEX `qa_inspections_spec_code_spec_version_idx`(`spec_code`, `spec_version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `coa_certificates` (
    `coa_no` VARCHAR(32) NOT NULL,
    `issued_at` DATETIME(0) NOT NULL,
    `delivery_no` VARCHAR(32) NULL,
    `cl_lot_no` VARCHAR(32) NULL,
    `ck_lot_no` VARCHAR(32) NULL,
    `customer_code` VARCHAR(32) NOT NULL,
    `product_sku` VARCHAR(32) NOT NULL,
    `ffa_pct` DECIMAL(5, 2) NULL,
    `mc_pct` DECIMAL(5, 2) NULL,
    `moisture_pct` DECIMAL(5, 2) NULL,
    `spec_code` VARCHAR(32) NOT NULL,
    `spec_version` INTEGER NOT NULL DEFAULT 1,
    `status` VARCHAR(32) NOT NULL DEFAULT 'ISSUED',
    `issued_by` INTEGER NULL,

    INDEX `coa_certificates_delivery_no_idx`(`delivery_no`),
    INDEX `coa_certificates_cl_lot_no_idx`(`cl_lot_no`),
    INDEX `coa_certificates_ck_lot_no_idx`(`ck_lot_no`),
    INDEX `coa_certificates_customer_code_idx`(`customer_code`),
    INDEX `coa_certificates_spec_code_spec_version_idx`(`spec_code`, `spec_version`),
    PRIMARY KEY (`coa_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tank_put_aways` (
    `lot_no` VARCHAR(32) NOT NULL,
    `at` DATETIME(0) NOT NULL,
    `tank_code` VARCHAR(32) NOT NULL,
    `kg` DECIMAL(12, 3) NOT NULL,

    INDEX `tank_put_aways_tank_code_at_idx`(`tank_code`, `at`),
    PRIMARY KEY (`lot_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `consolidations` (
    `cl_lot_no` VARCHAR(32) NOT NULL,
    `consolidated_at` DATETIME(0) NOT NULL,
    `dest_tank_code` VARCHAR(32) NOT NULL,
    `output_kg` DECIMAL(12, 3) NOT NULL,
    `remaining_kg` DECIMAL(12, 3) NOT NULL,

    INDEX `consolidations_consolidated_at_cl_lot_no_idx`(`consolidated_at`, `cl_lot_no`),
    INDEX `consolidations_dest_tank_code_idx`(`dest_tank_code`),
    PRIMARY KEY (`cl_lot_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `consolidation_sources` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `cl_lot_no` VARCHAR(32) NOT NULL,
    `lot_no` VARCHAR(32) NOT NULL,
    `tank_code` VARCHAR(32) NOT NULL,
    `kg` DECIMAL(12, 3) NOT NULL,

    UNIQUE INDEX `consolidation_sources_lot_no_key`(`lot_no`),
    INDEX `consolidation_sources_tank_code_idx`(`tank_code`),
    UNIQUE INDEX `consolidation_sources_cl_lot_no_lot_no_key`(`cl_lot_no`, `lot_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `packaging` (
    `package_no` VARCHAR(48) NOT NULL,
    `packaged_at` DATETIME(0) NOT NULL,
    `cl_lot_no` VARCHAR(32) NOT NULL,
    `tank_code` VARCHAR(32) NOT NULL,
    `packaging_type_code` ENUM('DRUM', 'IBC', 'TANK_CAR') NOT NULL,
    `container_no` VARCHAR(64) NULL,
    `gross_kg` DECIMAL(12, 3) NOT NULL,
    `tare_kg` DECIMAL(12, 3) NOT NULL DEFAULT 0,
    `net_kg` DECIMAL(12, 3) NOT NULL,

    INDEX `packaging_cl_lot_no_idx`(`cl_lot_no`),
    INDEX `packaging_tank_code_idx`(`tank_code`),
    INDEX `packaging_packaged_at_idx`(`packaged_at`),
    PRIMARY KEY (`package_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_orders` (
    `so_number` VARCHAR(32) NOT NULL,
    `customer_code` VARCHAR(32) NOT NULL,
    `order_date` DATETIME(0) NOT NULL,
    `target_delivery_date` DATETIME(0) NULL,
    `customer_po_ref` VARCHAR(100) NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'OPEN',

    INDEX `sales_orders_customer_code_idx`(`customer_code`),
    INDEX `sales_orders_order_date_idx`(`order_date`),
    PRIMARY KEY (`so_number`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_order_lines` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `so_number` VARCHAR(32) NOT NULL,
    `product_sku` VARCHAR(32) NOT NULL,
    `kg` DECIMAL(12, 3) NOT NULL,
    `unit_price` DECIMAL(12, 4) NOT NULL,

    INDEX `sales_order_lines_so_number_idx`(`so_number`),
    INDEX `sales_order_lines_product_sku_idx`(`product_sku`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `deliveries` (
    `delivery_no` VARCHAR(32) NOT NULL,
    `so_number` VARCHAR(32) NULL,
    `customer_code` VARCHAR(32) NOT NULL,
    `delivery_date` DATETIME(0) NOT NULL,
    `dispatched_at` DATETIME(0) NULL,
    `vehicle_no` VARCHAR(64) NULL,

    INDEX `deliveries_so_number_idx`(`so_number`),
    INDEX `deliveries_customer_code_idx`(`customer_code`),
    INDEX `deliveries_delivery_date_idx`(`delivery_date`),
    PRIMARY KEY (`delivery_no`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `delivery_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `delivery_no` VARCHAR(32) NOT NULL,
    `package_no` VARCHAR(48) NULL,
    `ck_lot_no` VARCHAR(32) NULL,
    `kg` DECIMAL(12, 3) NOT NULL,

    UNIQUE INDEX `delivery_items_package_no_key`(`package_no`),
    INDEX `delivery_items_delivery_no_idx`(`delivery_no`),
    INDEX `delivery_items_ck_lot_no_idx`(`ck_lot_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `password_reset_requests` ADD CONSTRAINT `password_reset_requests_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `password_reset_requests` ADD CONSTRAINT `password_reset_requests_resolved_by_fkey` FOREIGN KEY (`resolved_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `production_plans` ADD CONSTRAINT `production_plans_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `production_plan_items` ADD CONSTRAINT `production_plan_items_plan_no_fkey` FOREIGN KEY (`plan_no`) REFERENCES `production_plans`(`plan_no`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `production_plan_items` ADD CONSTRAINT `production_plan_items_so_number_fkey` FOREIGN KEY (`so_number`) REFERENCES `sales_orders`(`so_number`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `production_plan_items` ADD CONSTRAINT `production_plan_items_linked_batch_no_fkey` FOREIGN KEY (`linked_batch_no`) REFERENCES `batches`(`batch_no`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rm_procurement_plans` ADD CONSTRAINT `rm_procurement_plans_plan_no_fkey` FOREIGN KEY (`plan_no`) REFERENCES `production_plans`(`plan_no`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rm_procurement_plans` ADD CONSTRAINT `rm_procurement_plans_raw_material_sku_fkey` FOREIGN KEY (`raw_material_sku`) REFERENCES `raw_materials`(`sku`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rm_procurement_plans` ADD CONSTRAINT `rm_procurement_plans_supplier_code_fkey` FOREIGN KEY (`supplier_code`) REFERENCES `suppliers`(`code`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receivings` ADD CONSTRAINT `receivings_raw_material_sku_fkey` FOREIGN KEY (`raw_material_sku`) REFERENCES `raw_materials`(`sku`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receivings` ADD CONSTRAINT `receivings_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receiving_suppliers` ADD CONSTRAINT `receiving_suppliers_lot_no_fkey` FOREIGN KEY (`lot_no`) REFERENCES `receivings`(`lot_no`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receiving_suppliers` ADD CONSTRAINT `receiving_suppliers_supplier_code_fkey` FOREIGN KEY (`supplier_code`) REFERENCES `suppliers`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cold_put_aways` ADD CONSTRAINT `cold_put_aways_lot_no_fkey` FOREIGN KEY (`lot_no`) REFERENCES `receivings`(`lot_no`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cold_put_aways` ADD CONSTRAINT `cold_put_aways_cabinet_code_fkey` FOREIGN KEY (`cabinet_code`) REFERENCES `cold_cabinets`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requisitions` ADD CONSTRAINT `requisitions_raw_material_sku_fkey` FOREIGN KEY (`raw_material_sku`) REFERENCES `raw_materials`(`sku`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requisitions` ADD CONSTRAINT `requisitions_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requisition_issues` ADD CONSTRAINT `requisition_issues_requisition_no_fkey` FOREIGN KEY (`requisition_no`) REFERENCES `requisitions`(`requisition_no`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requisition_issues` ADD CONSTRAINT `requisition_issues_lot_no_fkey` FOREIGN KEY (`lot_no`) REFERENCES `receivings`(`lot_no`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requisition_issues` ADD CONSTRAINT `requisition_issues_cabinet_code_fkey` FOREIGN KEY (`cabinet_code`) REFERENCES `cold_cabinets`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requisition_returns` ADD CONSTRAINT `requisition_returns_requisition_no_fkey` FOREIGN KEY (`requisition_no`) REFERENCES `requisitions`(`requisition_no`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requisition_returns` ADD CONSTRAINT `requisition_returns_lot_no_fkey` FOREIGN KEY (`lot_no`) REFERENCES `receivings`(`lot_no`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requisition_returns` ADD CONSTRAINT `requisition_returns_cabinet_code_fkey` FOREIGN KEY (`cabinet_code`) REFERENCES `cold_cabinets`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `batches` ADD CONSTRAINT `batches_requisition_no_fkey` FOREIGN KEY (`requisition_no`) REFERENCES `requisitions`(`requisition_no`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `batches` ADD CONSTRAINT `batches_tank_code_fkey` FOREIGN KEY (`tank_code`) REFERENCES `tanks`(`code`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `batches` ADD CONSTRAINT `batches_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `finish_goods` ADD CONSTRAINT `finish_goods_batch_no_fkey` FOREIGN KEY (`batch_no`) REFERENCES `batches`(`batch_no`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `crackling_lots` ADD CONSTRAINT `crackling_lots_product_sku_fkey` FOREIGN KEY (`product_sku`) REFERENCES `products`(`sku`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `crackling_sources` ADD CONSTRAINT `crackling_sources_ck_lot_no_fkey` FOREIGN KEY (`ck_lot_no`) REFERENCES `crackling_lots`(`ck_lot_no`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `crackling_sources` ADD CONSTRAINT `crackling_sources_batch_no_fkey` FOREIGN KEY (`batch_no`) REFERENCES `batches`(`batch_no`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `qa_inspections` ADD CONSTRAINT `qa_inspections_spec_code_spec_version_fkey` FOREIGN KEY (`spec_code`, `spec_version`) REFERENCES `qa_specs`(`spec_code`, `spec_version`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `qa_inspections` ADD CONSTRAINT `qa_inspections_retest_of_id_fkey` FOREIGN KEY (`retest_of_id`) REFERENCES `qa_inspections`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `qa_inspections` ADD CONSTRAINT `qa_inspections_inspector_id_fkey` FOREIGN KEY (`inspector_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coa_certificates` ADD CONSTRAINT `coa_certificates_delivery_no_fkey` FOREIGN KEY (`delivery_no`) REFERENCES `deliveries`(`delivery_no`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coa_certificates` ADD CONSTRAINT `coa_certificates_cl_lot_no_fkey` FOREIGN KEY (`cl_lot_no`) REFERENCES `consolidations`(`cl_lot_no`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coa_certificates` ADD CONSTRAINT `coa_certificates_ck_lot_no_fkey` FOREIGN KEY (`ck_lot_no`) REFERENCES `crackling_lots`(`ck_lot_no`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coa_certificates` ADD CONSTRAINT `coa_certificates_customer_code_fkey` FOREIGN KEY (`customer_code`) REFERENCES `customers`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coa_certificates` ADD CONSTRAINT `coa_certificates_product_sku_fkey` FOREIGN KEY (`product_sku`) REFERENCES `products`(`sku`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coa_certificates` ADD CONSTRAINT `coa_certificates_spec_code_spec_version_fkey` FOREIGN KEY (`spec_code`, `spec_version`) REFERENCES `qa_specs`(`spec_code`, `spec_version`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coa_certificates` ADD CONSTRAINT `coa_certificates_issued_by_fkey` FOREIGN KEY (`issued_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tank_put_aways` ADD CONSTRAINT `tank_put_aways_tank_code_fkey` FOREIGN KEY (`tank_code`) REFERENCES `tanks`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `consolidations` ADD CONSTRAINT `consolidations_dest_tank_code_fkey` FOREIGN KEY (`dest_tank_code`) REFERENCES `tanks`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `consolidation_sources` ADD CONSTRAINT `consolidation_sources_cl_lot_no_fkey` FOREIGN KEY (`cl_lot_no`) REFERENCES `consolidations`(`cl_lot_no`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `consolidation_sources` ADD CONSTRAINT `consolidation_sources_lot_no_fkey` FOREIGN KEY (`lot_no`) REFERENCES `tank_put_aways`(`lot_no`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `consolidation_sources` ADD CONSTRAINT `consolidation_sources_tank_code_fkey` FOREIGN KEY (`tank_code`) REFERENCES `tanks`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `packaging` ADD CONSTRAINT `packaging_cl_lot_no_fkey` FOREIGN KEY (`cl_lot_no`) REFERENCES `consolidations`(`cl_lot_no`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `packaging` ADD CONSTRAINT `packaging_tank_code_fkey` FOREIGN KEY (`tank_code`) REFERENCES `tanks`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `packaging` ADD CONSTRAINT `packaging_packaging_type_code_fkey` FOREIGN KEY (`packaging_type_code`) REFERENCES `packaging_types`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sales_orders` ADD CONSTRAINT `sales_orders_customer_code_fkey` FOREIGN KEY (`customer_code`) REFERENCES `customers`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sales_order_lines` ADD CONSTRAINT `sales_order_lines_so_number_fkey` FOREIGN KEY (`so_number`) REFERENCES `sales_orders`(`so_number`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sales_order_lines` ADD CONSTRAINT `sales_order_lines_product_sku_fkey` FOREIGN KEY (`product_sku`) REFERENCES `products`(`sku`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `deliveries` ADD CONSTRAINT `deliveries_so_number_fkey` FOREIGN KEY (`so_number`) REFERENCES `sales_orders`(`so_number`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `deliveries` ADD CONSTRAINT `deliveries_customer_code_fkey` FOREIGN KEY (`customer_code`) REFERENCES `customers`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `delivery_items` ADD CONSTRAINT `delivery_items_delivery_no_fkey` FOREIGN KEY (`delivery_no`) REFERENCES `deliveries`(`delivery_no`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `delivery_items` ADD CONSTRAINT `delivery_items_package_no_fkey` FOREIGN KEY (`package_no`) REFERENCES `packaging`(`package_no`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `delivery_items` ADD CONSTRAINT `delivery_items_ck_lot_no_fkey` FOREIGN KEY (`ck_lot_no`) REFERENCES `crackling_lots`(`ck_lot_no`) ON DELETE SET NULL ON UPDATE CASCADE;
