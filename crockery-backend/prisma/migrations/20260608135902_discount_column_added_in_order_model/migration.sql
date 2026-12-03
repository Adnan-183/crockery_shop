-- AlterTable
ALTER TABLE "order" ADD COLUMN     "totalDiscount" DECIMAL(65,30) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "order_item" ADD COLUMN     "discount" DECIMAL(65,30) NOT NULL DEFAULT 0;
