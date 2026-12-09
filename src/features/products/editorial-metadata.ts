type EditorialMetadata = {
  seoTitle?: string | null;
  seoDescription?: string | null;
};

/** Editorial overrides affect only metadata, never product identity or visible copy. */
export function resolveProductEditorialMetadata(
  product: EditorialMetadata,
  fallback: { title: string; description: string },
) {
  return {
    title: product.seoTitle?.trim() || fallback.title,
    description: product.seoDescription?.trim() || fallback.description,
  };
}
