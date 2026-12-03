ALTER TABLE `orders`
ADD COLUMN `userId` INTEGER NOT NULL DEFAULT 0;

CREATE INDEX `orders_userId_idx` ON `orders`(`userId`);
