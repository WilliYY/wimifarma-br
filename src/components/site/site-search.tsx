"use client";

import {
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  Suspense,
} from "react";
import { recentSearches, rememberSearch } from "@/features/products/search-history";
import { flushSync } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Loader2, Search, X } from "lucide-react";
import { ProductSearchResults } from "@/components/site/product-search-results";
import { productSearchHref, type PublicCatalogSearchItem, type PublicProductSearchItem } from "@/features/products/public-search";

type SearchResponse = {
  data?: {
    products: PublicCatalogSearchItem[];
    relatedProducts: PublicProductSearchItem[];
    correctedQuery?: string | null;
    discoveryProducts?: PublicCatalogSearchItem[];
  };
  error?: string;
};

const emptyResults = {
  products: [] as PublicCatalogSearchItem[],
  relatedProducts: [] as PublicProductSearchItem[],
  correctedQuery: null as string | null,
  discoveryProducts: [] as PublicCatalogSearchItem[],
};

function SearchRouteSync({ onQueryChange, onSearch }: { onQueryChange: (query: string) => void; onSearch: (query: string) => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeQuery = searchParams.get("q")?.trim().slice(0, 80) ?? "";
  useEffect(() => { onQueryChange(routeQuery); if (pathname === "/busca" && routeQuery) onSearch(routeQuery); }, [pathname, routeQuery, onQueryChange, onSearch]);
  return null;
}

export function SiteSearch() {
  const router = useRouter();
  const desktopInputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileSearchRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const recordSearch = useCallback((value: string) => {
    try { setHistory(rememberSearch(window.sessionStorage, value)); } catch { /* Session storage is optional. */ }
  }, []);
  useEffect(() => { try { setHistory(recentSearches(window.sessionStorage)); } catch { /* Session storage is optional. */ } }, []);
  const [responseResults, setResults] = useState(emptyResults);
  const [completedQuery, setCompletedQuery] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requestLoading, setIsLoading] = useState(false);
  const [isDesktopOpen, setIsDesktopOpen] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const trimmedQuery = query.trim();
  const results = completedQuery === trimmedQuery ? responseResults : emptyResults;
  const isLoading = requestLoading || (trimmedQuery.length >= 2 && completedQuery !== trimmedQuery);
  const items = useMemo(
    () => [...results.products, ...results.relatedProducts, ...results.discoveryProducts],
    [results],
  );

  useEffect(() => {
    setActiveId(null);
    setCompletedQuery(null);
    if (trimmedQuery.length < 2) {
      setResults(emptyResults);
      setActiveId(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setIsLoading(true);
      setError(null);

      try {
        const response = await fetch(
          `/api/produtos/busca?q=${encodeURIComponent(trimmedQuery)}`,
          { cache: "no-store", signal: controller.signal },
        );
        const payload = (await response.json()) as SearchResponse;

        if (controller.signal.aborted) return;

        if (!response.ok || !payload.data) {
          throw new Error(payload.error || "Nao foi possivel buscar agora.");
        }

        setResults({ ...payload.data, discoveryProducts: payload.data.discoveryProducts ?? [], correctedQuery: payload.data.correctedQuery ?? null });
        setCompletedQuery(trimmedQuery);
        setActiveId(
          (currentId) =>
            [...payload.data!.products, ...payload.data!.relatedProducts].find(
              (item) => item.id === currentId,
            )?.id ?? payload.data!.products[0]?.id ?? null,
        );
      } catch (requestError) {
        if (controller.signal.aborted) {
          return;
        }
        setResults(emptyResults);
        setCompletedQuery(trimmedQuery);
        setActiveId(null);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Nao foi possivel buscar agora.",
        );
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }, 240);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [trimmedQuery]);

  useEffect(() => {
    if (!isMobileOpen) return;

    const desktopViewport = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = () => {
      if (desktopViewport.matches) {
        setIsMobileOpen(false);
      }
    };
    const closeFromOutside = (event: Event) => {
      if (event.target instanceof Node && !mobileSearchRef.current?.contains(event.target)) {
        setIsMobileOpen(false);
      }
    };
    desktopViewport.addEventListener("change", closeOnDesktop);
    document.addEventListener("pointerdown", closeFromOutside);
    document.addEventListener("focusin", closeFromOutside);
    closeOnDesktop();

    return () => {
      desktopViewport.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("pointerdown", closeFromOutside);
      document.removeEventListener("focusin", closeFromOutside);
    };
  }, [isMobileOpen]);

  function closeSearch() {
    setIsDesktopOpen(false);
    setIsMobileOpen(false);
  }

  function toggleMobileSearch() {
    if (isMobileOpen) {
      closeSearch();
      mobileTriggerRef.current?.focus({ preventScroll: true });
      return;
    }

    // Keep input focus in the tap event so mobile browsers can open the keyboard.
    flushSync(() => setIsMobileOpen(true));
    mobileInputRef.current?.focus({ preventScroll: true });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!trimmedQuery) {
      (isMobileOpen ? mobileInputRef : desktopInputRef).current?.focus();
      return;
    }

    recordSearch(trimmedQuery);
    closeSearch();
    router.push(productSearchHref(trimmedQuery));
  }

  function chooseResult() { recordSearch(trimmedQuery); closeSearch(); }

  function recallSearch(value: string) {
    setQuery(value);
    recordSearch(value);
    closeSearch();
    router.push(productSearchHref(value));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      if (!isMobileOpen) {
        closeSearch();
        event.currentTarget.blur();
      }
      return;
    }

    if (!items.length || !["ArrowDown", "ArrowUp"].includes(event.key)) return;

    event.preventDefault();
    const currentIndex = items.findIndex((item) => item.id === activeId);
    const direction = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex =
      currentIndex < 0
        ? direction > 0
          ? 0
          : items.length - 1
        : (currentIndex + direction + items.length) % items.length;
    setActiveId(items[nextIndex].id);
  }

  function handleDesktopBlur(event: FocusEvent<HTMLFormElement>) {
    const nextTarget = event.relatedTarget;
    if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
      setIsDesktopOpen(false);
    }
  }

  function handleMobileKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!isMobileOpen || event.key !== "Escape") return;
    event.preventDefault();
    closeSearch();
    mobileTriggerRef.current?.focus({ preventScroll: true });
  }

  function handleClear() {
    setQuery("");
    setResults(emptyResults);
    setActiveId(null);
    setError(null);
    (isMobileOpen ? mobileInputRef : desktopInputRef).current?.focus();
  }

  const desktopActiveOptionId = activeId
    ? `desktop-site-search-option-${activeId}`
    : undefined;
  const mobileActiveOptionId = activeId
    ? `mobile-site-search-option-${activeId}`
    : undefined;

  return (
    <>
      <Suspense fallback={null}><SearchRouteSync onQueryChange={setQuery} onSearch={recordSearch} /></Suspense>
      <form
        action="/busca"
        data-header-search
        className="site-search-form group/search relative z-20 mx-auto hidden min-w-0 h-14 w-full max-w-[42rem] flex-1 items-center gap-2 rounded-full border border-white/80 bg-white/98 py-1.5 pl-2 pr-1.5 shadow-[0_14px_36px_rgba(0,0,0,0.16),inset_0_1px_0_rgba(255,255,255,0.95)] transition duration-300 focus-within:border-brand/60 focus-within:shadow-[0_18px_44px_rgba(200,16,46,0.18),inset_0_1px_0_rgba(255,255,255,0.95)] focus-within:ring-4 focus-within:ring-brand/15 md:flex"
        onBlur={handleDesktopBlur}
        onFocus={() => setIsDesktopOpen(true)}
        onSubmit={handleSubmit}
        role="search"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand transition duration-300 group-focus-within/search:rotate-[-8deg] group-focus-within/search:bg-brand group-focus-within/search:text-white">
          {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Search className="h-5 w-5" />}
        </span>
        <input
          aria-activedescendant={desktopActiveOptionId}
          aria-autocomplete="list"
          aria-controls="desktop-product-search-results"
          aria-expanded={isDesktopOpen}
          aria-haspopup="listbox"
          aria-label="Buscar produtos"
          autoComplete="off"
          className="h-full min-w-0 flex-1 appearance-none bg-transparent font-body text-[0.95rem] font-medium text-ink outline-none placeholder:text-[#6e7e95] [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          maxLength={80}
          name="q"
          onClick={() => setIsDesktopOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setIsDesktopOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Produto, EAN ou princípio ativo"
          ref={desktopInputRef}
          role="combobox"
          type="search"
          value={query}
        />
        {trimmedQuery ? (
          <button
            aria-label="Limpar busca"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#53647c] transition hover:bg-brand-soft hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
            onClick={handleClear}
            type="button"
          >
            <X className="h-4 w-4 stroke-[2.8]" />
          </button>
        ) : null}
        <button
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-brand px-5 font-body text-sm font-black text-white shadow-[0_12px_28px_rgba(200,16,46,0.26)] transition duration-300 hover:-translate-y-0.5 hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 lg:px-6"
          type="submit"
        >
          <span>Encontrar</span>
          <ArrowRight className="h-4 w-4 stroke-[2.6]" />
        </button>
        {isDesktopOpen ? (
          <div className="absolute left-0 right-0 top-[calc(100%+0.6rem)] z-50">
            <ProductSearchResults
              activeId={activeId}
              correctedQuery={results.correctedQuery}
              error={error}
              id="desktop-product-search-results"
              isLoading={isLoading}
              onActiveChange={setActiveId}
              onChoose={chooseResult}
              optionIdPrefix="desktop-site-search-option"
              products={results.products}
              query={query}
              relatedProducts={results.relatedProducts}
              discoveryProducts={results.discoveryProducts}
              recentSearches={history}
              onRecallSearch={recallSearch}
            />
          </div>
        ) : null}
      </form>

      <div className="shrink-0 md:hidden" onKeyDown={handleMobileKeyDown} ref={mobileSearchRef}>
        <button
          aria-controls={isMobileOpen ? "mobile-site-search" : undefined}
          aria-expanded={isMobileOpen}
          aria-label={isMobileOpen ? "Fechar busca de produtos" : "Abrir busca de produtos"}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-white text-brand shadow-[0_10px_24px_rgba(0,0,0,0.18)] transition hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          data-header-mobile-search
          onClick={toggleMobileSearch}
          ref={mobileTriggerRef}
          type="button"
        >
          {isMobileOpen ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
        </button>

        {isMobileOpen ? (
          <div className="absolute inset-x-2 top-full z-30 mx-auto max-w-xl rounded-2xl border border-line bg-white p-2 shadow-xl" id="mobile-site-search">
            <form action="/busca" aria-label="Busca de produtos" className="site-search-form relative flex h-14 items-center gap-2 rounded-full border border-line bg-white p-1.5 pl-3 focus-within:border-brand/60" onSubmit={handleSubmit} role="search">
              {isLoading ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-brand" /> : <Search className="h-5 w-5 shrink-0 text-brand" />}
              <input
                aria-activedescendant={mobileActiveOptionId}
                aria-autocomplete="list"
                aria-controls="mobile-product-search-results"
                aria-expanded="true"
                aria-haspopup="listbox"
                aria-label="Buscar produtos"
                autoComplete="off"
                className="h-full min-w-0 flex-1 appearance-none bg-transparent text-base font-semibold text-ink outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
                maxLength={80}
                name="q"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Produto, EAN ou princípio ativo"
                ref={mobileInputRef}
                role="combobox"
                type="search"
                value={query}
              />
              {trimmedQuery ? (
                <button aria-label="Limpar busca" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-brand-soft hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40" onClick={handleClear} type="button">
                  <X className="h-4 w-4" />
                </button>
              ) : null}
              <button aria-label="Ver todos os resultados" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white" type="submit">
                <ArrowRight className="h-5 w-5" />
              </button>
            </form>

            <div className="mt-2 [&>div]:max-h-[min(20rem,38dvh)] [&>div]:overscroll-contain [&>div]:shadow-none">
              <ProductSearchResults
                activeId={activeId}
                correctedQuery={results.correctedQuery}
                error={error}
                id="mobile-product-search-results"
                isLoading={isLoading}
                onActiveChange={setActiveId}
                onChoose={chooseResult}
                optionIdPrefix="mobile-site-search-option"
                products={results.products}
                query={query}
                relatedProducts={results.relatedProducts}
              discoveryProducts={results.discoveryProducts}
              recentSearches={history}
              onRecallSearch={recallSearch}
              />
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
