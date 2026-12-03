ALTER TABLE `payments`
ADD COLUMN `userId` INTEGER NOT NULL DEFAULT 0;

CREATE INDEX `payments_userId_idx` ON `payments`(`userId`);
