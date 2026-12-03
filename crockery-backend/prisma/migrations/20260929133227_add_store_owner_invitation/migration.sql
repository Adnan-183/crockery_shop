-- CreateTable
CREATE TABLE "store_owner_invitation" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_owner_invitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "store_owner_invitation_tokenHash_key" ON "store_owner_invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "store_owner_invitation_storeId_userId_idx" ON "store_owner_invitation"("storeId", "userId");

-- AddForeignKey
ALTER TABLE "store_owner_invitation" ADD CONSTRAINT "store_owner_invitation_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_owner_invitation" ADD CONSTRAINT "store_owner_invitation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
