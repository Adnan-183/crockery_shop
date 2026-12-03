-- Pre-booking: a store-level "deliver from" date, and a per-order snapshot of it.
ALTER TABLE "store_settings" ADD COLUMN "preorderShipsFrom" TIMESTAMP(3);

ALTER TABLE "order" ADD COLUMN "isPreorder" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "preorderShipsFrom" TIMESTAMP(3);
