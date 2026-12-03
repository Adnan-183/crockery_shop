-- CreateEnum
CREATE TYPE "AdvancePaymentMethod" AS ENUM ('BANK_TRANSFER', 'JAZZCASH', 'EASYPAISA');

-- CreateEnum
CREATE TYPE "AdvancePaymentStatus" AS ENUM ('SUBMITTED', 'VERIFIED', 'REJECTED');

-- AlterTable
ALTER TABLE "order" ADD COLUMN     "advancePaymentAmount" DECIMAL(18,2),
ADD COLUMN     "advancePaymentMethod" "AdvancePaymentMethod",
ADD COLUMN     "advancePaymentReference" TEXT,
ADD COLUMN     "advancePaymentReviewNote" TEXT,
ADD COLUMN     "advancePaymentReviewedAt" TIMESTAMP(3),
ADD COLUMN     "advancePaymentStatus" "AdvancePaymentStatus",
ADD COLUMN     "advancePaymentSubmittedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "store_settings" ADD COLUMN     "advancePaymentAccounts" JSONB,
ADD COLUMN     "advancePaymentPercent" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "order_storeId_advancePaymentReference_key" ON "order"("storeId", "advancePaymentReference");

