"use client";

import Image from "next/image";
import { TreePine } from "lucide-react";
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

export function ChristmasProductBadge({ offer = false, className = "" }: { offer?: boolean; className?: string }) {
  if (!useChristmasCampaign()) return null;
  if (offer) return (
    <Image alt="Oferta de Natal" className={`h-auto w-28 max-w-full shrink-0 sm:w-32 ${className}`} data-christmas-label="offer" height={117} src="/campaigns/natal-2026/selo.webp" width={640} sizes="(min-width: 640px) 128px, 112px" />
  );
  return (
    <span aria-hidden="true" className={`inline-flex w-fit max-w-full items-center gap-1 rounded-full border border-[#d9af68] bg-[#fff7e5] px-2 py-1 text-[0.65rem] font-bold leading-tight text-[#641628] ${className}`} data-christmas-label="store">
      <TreePine aria-hidden="true" className="size-3 shrink-0" /> Natal Wimifarma
    </span>
  );
}
