
-- Tambahkan relasi transaksi ke booking tanpa menghapus data lama.
ALTER TABLE "Transaction"
ADD COLUMN "bookingId" TEXT;

-- Hubungkan transaksi lama berdasarkan Booking.transactionId.
UPDATE "Transaction" AS t
SET "bookingId" = b.id
FROM "Booking" AS b
WHERE b."transactionId" = t.id
  AND t."bookingId" IS NULL;

-- Indeks untuk pencarian transaksi berdasarkan booking.
CREATE INDEX "Transaction_bookingId_idx"
ON "Transaction"("bookingId");

-- Foreign key untuk relasi transaksi baru.
ALTER TABLE "Transaction"
ADD CONSTRAINT "Transaction_bookingId_fkey"
FOREIGN KEY ("bookingId")
REFERENCES "Booking"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
