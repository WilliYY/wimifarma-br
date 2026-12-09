"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { christmasCampaign, isChristmasCampaignActive } from "@/features/offers/christmas";
import { WEEKLY_CAMPAIGN_CEILING_PERCENT } from "@/features/offers/campaign";
import { BrandSignature } from "./brand-signature";

const ChristmasContext = createContext(false);

export function ChristmasCampaignProvider({ children, initialActive }: { children: ReactNode; initialActive: boolean }) {
  const [active, setActive] = useState(initialActive);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      const now = Date.now();
      setActive(isChristmasCampaignActive(now));
      const boundary = now < christmasCampaign.startsAt ? christmasCampaign.startsAt : christmasCampaign.endsAt;
      if (now < boundary) timer = setTimeout(update, Math.min(boundary - now, 2_147_483_647));
    };
    update();
    window.addEventListener("focus", update);
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return <ChristmasContext.Provider value={active}>{children}</ChristmasContext.Provider>;
}

export function useChristmasCampaign() {
  return useContext(ChristmasContext);
}

export function ChristmasOfferBadge({ className = "" }: { className?: string } = {}) {
  return useChristmasCampaign() ? (
    <Image alt="Oferta de Natal" className={`h-auto w-28 max-w-full shrink-0 sm:w-32 ${className}`} height={117} src="/campaigns/natal-2026/selo.webp" width={640} sizes="(min-width: 640px) 128px, 112px" />
  ) : null;
}

export function ChristmasBanner({ placement, fallback = null }: { placement: "home" | "offers"; fallback?: ReactNode }) {
  if (!useChristmasCampaign()) return fallback;
  const offersPage = placement === "offers";
  const Heading = offersPage ? "h1" : "h2";
  return (
    <section data-christmas-banner aria-labelledby={`christmas-title-${placement}`} className="relative isolate overflow-hidden rounded-2xl bg-[#58081c] text-[#fff2d9] shadow-[0_12px_32px_rgba(85,6,27,.24)] sm:rounded-[1.75rem]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-[54%] overflow-hidden opacity-85 [mask-image:linear-gradient(to_right,transparent,black_38%)] sm:w-[57%] sm:opacity-100">
        <Image alt="" className="absolute inset-y-0 right-0 h-full w-[270%] max-w-none object-cover object-right" height={640} priority sizes="(min-width: 1280px) 1440px, 100vw" src="/campaigns/natal-2026/banner.webp" width={1920} />
      </div>
      <div className="bg-linear-to-r from-[#650a20] via-[#650a20]/75 to-transparent px-5 py-6 sm:px-9 sm:py-9 lg:px-12 lg:py-10">
        <BrandSignature className="inline-flex rounded-full bg-[#fff2d9] px-2 py-1" />
        <Heading id={`christmas-title-${placement}`} className="mt-3 max-w-[11ch] text-3xl font-black leading-[1.05] tracking-tight sm:max-w-none sm:text-5xl lg:text-6xl">Ofertas de Natal</Heading>
        {offersPage ? <p className="mt-2 max-w-sm text-xs leading-5 sm:max-w-md sm:text-sm">Teto da campanha de {WEEKLY_CAMPAIGN_CEILING_PERCENT}%. Confira os descontos nos itens sinalizados.</p> : null}
        <Link className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#fff2d9] px-4 text-sm font-black text-[#630b20] hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#650a20] sm:mt-6 sm:px-5 sm:text-base" href={offersPage ? "#selecao-de-ofertas" : "/ofertas"}>
          {offersPage ? "Ver produtos" : "Ver ofertas de Natal"} <ArrowRight aria-hidden="true" size={17} />
        </Link>
      </div>
    </section>
  );
}
