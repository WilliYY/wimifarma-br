"use client";

import Image from "next/image";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { christmasCampaign, isChristmasCampaignActive } from "@/features/offers/christmas";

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
