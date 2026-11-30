import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type TouchEvent } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { ArrowIcon } from "./components";
import { LUXURY_EASE, TACTILE_TAP } from "./motion";

type HeroSlide = {
  id: string;
  image: string;
  alt: string;
  badge: string;
  headline: ReactNode;
  subline: string;
  primaryCta: { label: string; to: string; isAnchor?: boolean };
  secondaryCta?: { label: string; to: string };
  objectPositionDesktop: string;
  objectPositionMobile: string;
};

const HERO_SLIDES: HeroSlide[] = [
  {
    id: "lucknow-fleet",
    image: "/images/hero/hero-fleet.jpg",
    alt: "Drive Your Dreams five-car luxury rental fleet parked in front of Bara Imambara in Lucknow at dusk",
    badge: "LUCKNOW · PREMIER LUXURY CAR RENTALS",
    headline: (
      <>
        Your Journey.
        <br />
        <em>Your Rules.</em>
      </>
    ),
    subline:
      "Discover premium self-drive and chauffeur-driven car rentals in Lucknow, designed around your journey.",
    primaryCta: { label: "Book a Car", to: "#booking", isAnchor: true },
    secondaryCta: { label: "Explore Fleet", to: "/fleet" },
    objectPositionDesktop: "center 70%",
    objectPositionMobile: "35% 70%",
  },
  {
    id: "executive-night",
    image: "/images/hero/hero-slide-2.jpg",
    alt: "Luxury flagship sedan photographed at night in Lucknow",
    badge: "EXECUTIVE NIGHT DRIVES",
    headline: (
      <>
        Command
        <br />
        <em>Every Mile.</em>
      </>
    ),
    subline:
      "Flagship luxury sedans and SUVs delivered across Gomti Nagar, Hazratganj, and Amausi Airport.",
    primaryCta: { label: "Explore Fleet", to: "/fleet" },
    objectPositionDesktop: "center 62%",
    objectPositionMobile: "62% 62%",
  },
  {
    id: "wedding-convoys",
    image: "/images/hero/rumi-darwaza-hero.jpg",
    alt: "Rumi Darwaza heritage landmark in Lucknow illuminated at dusk",
    badge: "ROYAL WEDDING CONVOYS",
    headline: (
      <>
        Arrive in
        <br />
        <em>Nawabi Grace.</em>
      </>
    ),
    subline:
      "Curated wedding cars and uniformed chauffeurs for Lucknow's grandest celebrations.",
    primaryCta: { label: "View Services", to: "/services#service-03" },
    objectPositionDesktop: "center 52%",
    objectPositionMobile: "center 55%",
  },
  {
    id: "chauffeur-corporate",
    image: "/images/vehicles/audi-a6-matrix/primary.jpg",
    alt: "Audi A6 Matrix executive luxury sedan from Drive Your Dreams Lucknow fleet",
    badge: "CHAUFFEUR & CORPORATE",
    headline: (
      <>
        Effortless
        <br />
        <em>Executive Travel.</em>
      </>
    ),
    subline:
      "Quiet cabins, punctual airport curb pickups, and tailored corporate mobility.",
    primaryCta: { label: "Book a Car", to: "#booking", isAnchor: true },
    objectPositionDesktop: "65% 65%",
    objectPositionMobile: "55% 65%",
  },
  {
    id: "expressway-outstation",
    image: "/images/hero/hero-slide-5.jpg",
    alt: "Bara Imambara in Lucknow bathed in warm golden-hour light",
    badge: "EXPRESSWAY OUTSTATION",
    headline: (
      <>
        Beyond the City
        <br />
        <em>of Nawabs.</em>
      </>
    ),
    subline:
      "Comfortable highway journeys to Ayodhya, Varanasi, Agra, and Delhi with transparent km plans.",
    primaryCta: { label: "Browse SUVs", to: "/fleet?category=SUV" },
    objectPositionDesktop: "center 55%",
    objectPositionMobile: "center 55%",
  },
];

const AUTO_ADVANCE_MS = 5500;
const SLIDE_EASE: [number, number, number, number] = [0.42, 0, 0.2, 1];

export function HeroCarousel() {
  const shouldReduceMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [isPaused, setIsPaused] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 1024 : false
  );
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 64rem)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const onVisibility = () => setIsTabHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const goToSlide = useCallback(
    (nextIdx: number, explicitDir?: number) => {
      const normalized = (nextIdx + HERO_SLIDES.length) % HERO_SLIDES.length;
      if (normalized === activeIndex) return;
      const computedDir =
        explicitDir !== undefined ? explicitDir : normalized > activeIndex ? 1 : -1;
      setDirection(computedDir);
      setActiveIndex(normalized);
    },
    [activeIndex]
  );

  const handleNext = useCallback(() => {
    setDirection(1);
    setActiveIndex((prev) => (prev + 1) % HERO_SLIDES.length);
  }, []);

  const handlePrev = useCallback(() => {
    setDirection(-1);
    setActiveIndex((prev) => (prev - 1 + HERO_SLIDES.length) % HERO_SLIDES.length);
  }, []);

  // Auto-advance every 5.5s (pauses on hover, hidden tab, or reduced motion)
  useEffect(() => {
    if (shouldReduceMotion || isPaused || isTabHidden) return;
    const timer = window.setInterval(() => {
      handleNext();
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [shouldReduceMotion, isPaused, isTabHidden, handleNext]);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      handleNext();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      handlePrev();
    }
  };

  const handleTouchStart = (event: TouchEvent<HTMLElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    touchStartX.current = touch.clientX;
    touchStartY.current = touch.clientY;
  };

  const handleTouchEnd = (event: TouchEvent<HTMLElement>) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - touchStartX.current;
    const dy = touch.clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;

    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) handleNext();
      else handlePrev();
    }
  };

  const currentSlide = HERO_SLIDES[activeIndex];

  const slideVariants = {
    enter: (dir: number) =>
      shouldReduceMotion
        ? { opacity: 0 }
        : { x: dir > 0 ? "6%" : "-6%", opacity: 0.25 },
    center: {
      x: "0%",
      opacity: 1,
      transition: { duration: shouldReduceMotion ? 0.2 : 0.8, ease: SLIDE_EASE },
    },
    exit: (dir: number) =>
      shouldReduceMotion
        ? { opacity: 0, transition: { duration: 0.2 } }
        : {
            x: dir > 0 ? "-6%" : "6%",
            opacity: 0,
            transition: { duration: 0.75, ease: SLIDE_EASE },
          },
  };

  return (
    <section
      aria-label="Featured luxury car rental showcase"
      aria-roledescription="carousel"
      className="home-hero hero-carousel"
      onBlur={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchEnd={handleTouchEnd}
      onTouchStart={handleTouchStart}
      tabIndex={0}
    >
      {/* Background Slide Track */}
      <div className="hero-carousel-stage" aria-live="off">
        <AnimatePresence custom={direction} initial={false} mode="sync">
          <motion.div
            animate="center"
            className="hero-carousel-slide"
            custom={direction}
            exit="exit"
            initial="enter"
            key={currentSlide.id}
            variants={slideVariants}
          >
            <motion.img
              alt={currentSlide.alt}
              animate={shouldReduceMotion ? { scale: 1 } : { scale: 1.05 }}
              className="hero-carousel-img"
              decoding="async"
              {...({ fetchpriority: activeIndex === 0 ? "high" : "auto" } as Record<string, string>)}
              initial={{ scale: 1 }}
              loading={activeIndex === 0 ? "eager" : "lazy"}
              src={currentSlide.image}
              style={{
                objectPosition: isMobile
                  ? currentSlide.objectPositionMobile
                  : currentSlide.objectPositionDesktop,
              }}
              transition={
                shouldReduceMotion
                  ? { duration: 0 }
                  : { duration: AUTO_ADVANCE_MS / 1000, ease: "linear" }
              }
            />
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Soft Left-to-Right Readability Gradient (Desktop) / Top-to-Bottom (Mobile) */}
      <div aria-hidden="true" className="home-hero-shade-light hero-carousel-shade" />

      {/* Upper-Left Slide Copy with Staggered Entrance */}
      <div className="home-hero-content hero-carousel-content">
        <AnimatePresence mode="wait">
          <motion.div
            animate="visible"
            className="hero-carousel-copy"
            exit="exit"
            initial="hidden"
            key={currentSlide.id}
            variants={{
              hidden: {},
              visible: {
                transition: { staggerChildren: shouldReduceMotion ? 0 : 0.08, delayChildren: 0.06 },
              },
              exit: {
                opacity: 0,
                transition: { duration: 0.2, ease: LUXURY_EASE },
              },
            }}
          >
            <motion.div
              variants={{
                hidden: { opacity: 0, y: shouldReduceMotion ? 0 : 12 },
                visible: { opacity: 1, y: 0, transition: { duration: 0.42, ease: LUXURY_EASE } },
              }}
            >
              <div className="hero-location-badge">
                <span className="hero-badge-dot">⚜</span>
                <span className="hero-badge-text">{currentSlide.badge}</span>
              </div>
            </motion.div>

            <motion.div
              variants={{
                hidden: { opacity: 0, y: shouldReduceMotion ? 0 : 16 },
                visible: { opacity: 1, y: 0, transition: { duration: 0.46, ease: LUXURY_EASE } },
              }}
            >
              <h1>{currentSlide.headline}</h1>
            </motion.div>

            <motion.p
              variants={{
                hidden: { opacity: 0, y: shouldReduceMotion ? 0 : 12 },
                visible: { opacity: 1, y: 0, transition: { duration: 0.44, ease: LUXURY_EASE } },
              }}
            >
              {currentSlide.subline}
            </motion.p>

            <motion.div
              className="hero-actions"
              variants={{
                hidden: { opacity: 0, y: shouldReduceMotion ? 0 : 12 },
                visible: { opacity: 1, y: 0, transition: { duration: 0.42, ease: LUXURY_EASE } },
              }}
            >
              {currentSlide.primaryCta.isAnchor ? (
                <motion.a
                  className="button button--navy"
                  href={currentSlide.primaryCta.to}
                  whileHover={shouldReduceMotion ? undefined : { y: -2 }}
                  whileTap={shouldReduceMotion ? undefined : TACTILE_TAP}
                >
                  {currentSlide.primaryCta.label} <ArrowRight size={16} />
                </motion.a>
              ) : (
                <motion.div
                  style={{ display: "inline-flex" }}
                  whileHover={shouldReduceMotion ? undefined : { y: -2 }}
                  whileTap={shouldReduceMotion ? undefined : TACTILE_TAP}
                >
                  <Link className="button button--navy" to={currentSlide.primaryCta.to}>
                    {currentSlide.primaryCta.label} <ArrowRight size={16} />
                  </Link>
                </motion.div>
              )}

              {currentSlide.secondaryCta && (
                <motion.div
                  style={{ display: "inline-flex" }}
                  whileHover={shouldReduceMotion ? undefined : { y: -2 }}
                  whileTap={shouldReduceMotion ? undefined : TACTILE_TAP}
                >
                  <Link className="button button--outline" to={currentSlide.secondaryCta.to}>
                    {currentSlide.secondaryCta.label} <ArrowIcon />
                  </Link>
                </motion.div>
              )}
            </motion.div>
          </motion.div>
        </AnimatePresence>

        {/* Bottom-Left Pagination Dots (MyChoize style with Champagne Gold active pill) */}
        <div aria-label="Slide navigation" className="hero-carousel-dots" role="tablist">
          {HERO_SLIDES.map((slide, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                aria-controls={`hero-slide-${slide.id}`}
                aria-label={`Go to slide ${idx + 1}: ${slide.badge}`}
                aria-selected={isActive}
                className={`hero-carousel-dot${isActive ? " is-active" : ""}`}
                key={slide.id}
                onClick={() => goToSlide(idx)}
                role="tab"
                type="button"
              />
            );
          })}
        </div>
      </div>

      {/* Left / Right Arrow Controls */}
      <div className="hero-carousel-arrows">
        <button
          aria-label="Previous slide"
          className="hero-carousel-arrow"
          onClick={handlePrev}
          type="button"
        >
          <ChevronLeft size={20} />
        </button>
        <button
          aria-label="Next slide"
          className="hero-carousel-arrow"
          onClick={handleNext}
          type="button"
        >
          <ChevronRight size={20} />
        </button>
      </div>
    </section>
  );
}
