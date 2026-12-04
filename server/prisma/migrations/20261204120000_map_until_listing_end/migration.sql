-- Seller-chosen map display that lasts until the listing ends (default keeps the legacy one-hour check-in).
ALTER TABLE "Listing" ADD COLUMN "mapUntilListingEnd" BOOLEAN NOT NULL DEFAULT false;
