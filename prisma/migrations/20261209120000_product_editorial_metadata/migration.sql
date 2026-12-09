-- Optional editorial metadata; existing products retain their automatic fallback.
ALTER TABLE "Product"
  ADD COLUMN "seoTitle" TEXT,
  ADD COLUMN "seoDescription" TEXT;
