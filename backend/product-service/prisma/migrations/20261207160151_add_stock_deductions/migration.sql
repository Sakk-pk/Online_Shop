-- CreateTable
CREATE TABLE `stock_deductions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `orderId` INTEGER NOT NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'deducted',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `stock_deductions_orderId_key`(`orderId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_deduction_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `deductionId` INTEGER NOT NULL,
    `productId` INTEGER NOT NULL,
    `quantity` INTEGER NOT NULL,

    INDEX `stock_deduction_items_productId_idx`(`productId`),
    UNIQUE INDEX `stock_deduction_items_deductionId_productId_key`(`deductionId`, `productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `stock_deduction_items` ADD CONSTRAINT `stock_deduction_items_deductionId_fkey` FOREIGN KEY (`deductionId`) REFERENCES `stock_deductions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
