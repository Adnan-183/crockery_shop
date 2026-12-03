-- DropForeignKey
ALTER TABLE "store" DROP CONSTRAINT "store_ownerId_fkey";

-- AlterTable
ALTER TABLE "store" ALTER COLUMN "ownerId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "store" ADD CONSTRAINT "store_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
