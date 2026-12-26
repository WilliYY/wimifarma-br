import { FloatingWhatsApp } from "@/components/site/floating-whatsapp";
import { SiteVisitTracker } from "@/components/site/site-visit-tracker";
import { ShoppingNavigationTracker } from "@/components/site/shopping-navigation";
import { Suspense } from "react";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { CartProvider } from "@/components/site/cart-provider";
import { siteStructuredData } from "@/lib/seo";
import { serializeProductStructuredData } from "@/features/products/product-detail";
import { createHash } from "node:crypto";
import { auth } from "@/features/auth/auth";
import { safeMiaubyFirstName } from "@/features/miauby/greetings";
import { ClubSummaryProvider } from "@/hooks/club-summary-provider";
import { cartEmailReminderOwner } from "@/features/communications/cart-email-reminder-owner";
import { BlackFridayProvider } from "@/components/site/black-friday-provider";
import { isBlackFridayActive } from "@/features/offers/black-friday";
import { ChristmasCampaignProvider } from "@/components/site/christmas-campaign";
import { isChristmasCampaignActive } from "@/features/offers/christmas";

export default async function SiteLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await auth();
  const viewer = session?.user?.id ? {
    key: createHash("sha256").update(`miauby:${session.user.id}`).digest("hex").slice(0, 24),
    name: safeMiaubyFirstName(session.user.name) ?? "",
  } : null;
  return (
    <CartProvider paymentOwner={viewer?.key} emailReminderOwner={session?.user.role === "CUSTOMER" && session.user.id ? cartEmailReminderOwner(session.user.id) : undefined}>
      <ClubSummaryProvider key={viewer?.key ?? "anonymous"} ownerKey={viewer?.key ?? null}>
        <BlackFridayProvider initialActive={isBlackFridayActive()}>
          <ChristmasCampaignProvider initialActive={isChristmasCampaignActive()}>
            <script dangerouslySetInnerHTML={{ __html: serializeProductStructuredData(siteStructuredData()) }} type="application/ld+json" />
            <SiteVisitTracker />
            <Suspense fallback={null}><ShoppingNavigationTracker /></Suspense>
            <SiteHeader />
            <main className="flex-1">{children}</main>
            <FloatingWhatsApp viewer={viewer} />
            <SiteFooter />
          </ChristmasCampaignProvider>
        </BlackFridayProvider>
      </ClubSummaryProvider>
    </CartProvider>
  );
}
