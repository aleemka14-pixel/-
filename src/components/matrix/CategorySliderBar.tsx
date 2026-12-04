import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MarketSortOption } from './TrendingMarketsSection';

export interface CategorySliderItem {
  id: string;
  label: string;
}

export const SLIDER_CATEGORIES: CategorySliderItem[] = [
  { id: 'Trending', label: 'Trending' },
  { id: 'Elections', label: 'Elections' },
  { id: 'Politics', label: 'Politics' },
  { id: 'Sports', label: 'Sports' },
  { id: 'Culture', label: 'Culture' },
  { id: 'Crypto', label: 'Crypto' },
  { id: 'Finance', label: 'Finance' },
  { id: 'Technology', label: 'Technology' },
  { id: 'World Events', label: 'World Events' },
  { id: 'Entertainment', label: 'Entertainment' },
];

interface CategorySliderBarProps {
  selectedCategory: string;
  sortBy: MarketSortOption;
  onSelectSliderItem: (itemId: string) => void;
}

export function CategorySliderBar({
  selectedCategory,
  sortBy,
  onSelectSliderItem,
}: CategorySliderBarProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const activeId =
    selectedCategory === 'All' || selectedCategory === 'Trending'
      ? sortBy === 'trending' || selectedCategory === 'Trending'
        ? 'Trending'
        : ''
      : selectedCategory;

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    updateScrollState();
    window.addEventListener('resize', updateScrollState);
    return () => window.removeEventListener('resize', updateScrollState);
  }, [updateScrollState]);

  useEffect(() => {
    if (!activeId) return;
    const btn = itemRefs.current[activeId];
    if (btn) {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeId]);

  const scrollByAmount = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div className="sticky top-14 sm:top-16 z-30 w-full bg-[#050C08]/84 backdrop-blur-lg border-b border-[rgba(80,255,130,0.1)]">
      <div className="max-w-7xl mx-auto relative flex items-center">
        {/* Subtle left fade + scroll button */}
        {canScrollLeft && (
          <div className="hidden sm:flex items-center absolute left-0 inset-y-0 z-10 pl-2 pr-6 bg-gradient-to-r from-[#050C08] via-[#050C08]/90 to-transparent pointer-events-none">
            <button
              type="button"
              onClick={() => scrollByAmount(-220)}
              aria-label="Scroll categories left"
              className="pointer-events-auto w-7 h-7 rounded-full bg-[#0B1510] border border-[rgba(80,255,130,0.2)] text-[#A6B3AA] hover:text-white hover:border-[#39FF79]/50 flex items-center justify-center transition-colors cursor-pointer shadow-md"
            >
              <ChevronLeft size={15} />
            </button>
          </div>
        )}

        {/* Smooth horizontal category rail */}
        <div
          ref={scrollRef}
          onScroll={updateScrollState}
          role="tablist"
          aria-label="Market categories"
          className="w-full overflow-x-auto no-scrollbar scroll-smooth snap-x snap-proximity flex items-center gap-6 sm:gap-7 px-4 sm:px-6 h-10 sm:h-11"
        >
          {SLIDER_CATEGORIES.map((item) => {
            const isActive = activeId.toLowerCase() === item.id.toLowerCase();
            return (
              <button
                key={item.id}
                ref={(el) => {
                  itemRefs.current[item.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectSliderItem(item.id)}
                className={`relative h-full inline-flex items-center snap-start whitespace-nowrap shrink-0 text-[13.5px] sm:text-[14.5px] tracking-[-0.01em] transition-colors duration-200 cursor-pointer focus:outline-none ${
                  isActive
                    ? 'text-white font-semibold'
                    : 'text-[#95A69B] hover:text-[#DCE5EB] font-medium'
                }`}
              >
                <span>{item.label}</span>
                <span
                  aria-hidden="true"
                  className={`absolute bottom-0 inset-x-0 h-[2.5px] rounded-full transition-all duration-200 ${
                    isActive
                      ? 'bg-[#39FF79] opacity-100 shadow-[0_0_10px_rgba(57,255,121,0.75)]'
                      : 'bg-transparent opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {/* Subtle right fade + scroll button */}
        {canScrollRight && (
          <div className="hidden sm:flex items-center justify-end absolute right-0 inset-y-0 z-10 pr-2 pl-6 bg-gradient-to-l from-[#050C08] via-[#050C08]/90 to-transparent pointer-events-none">
            <button
              type="button"
              onClick={() => scrollByAmount(220)}
              aria-label="Scroll categories right"
              className="pointer-events-auto w-7 h-7 rounded-full bg-[#0B1510] border border-[rgba(80,255,130,0.2)] text-[#A6B3AA] hover:text-white hover:border-[#39FF79]/50 flex items-center justify-center transition-colors cursor-pointer shadow-md"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
