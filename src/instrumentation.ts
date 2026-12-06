export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    const { startPaymentMaintenance } = await import("@/features/payments/maintenance");
    startPaymentMaintenance();
    const { startCommerceMaintenance } = await import("@/features/miauby/commerce-service");
    startCommerceMaintenance();
    const { startCustomerEmailMaintenance } = await import("@/features/communications/customer-email-worker");
    startCustomerEmailMaintenance();
    const { startVisitorLocationCleanup } = await import("@/features/analytics/visitor-location");
    startVisitorLocationCleanup();
  }
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production" && process.env.PRODUCT_MAINTENANCE_ENABLED === "true") {
    const { startProductTrashMaintenance } = await import("@/features/products/trash-maintenance");
    startProductTrashMaintenance();
  }
}
