import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { LUXURY_EASE } from "./motion";

type ServiceShowcaseCard = {
  id: string;
  title: string;
  description: string;
  to: string;
  image: string;
  alt: string;
};

const SERVICE_SHOWCASE_CARDS: ServiceShowcaseCard[] = [
  {
    id: "self-drive",
    title: "Self-Drive Car Rentals in Lucknow",
    description: "Choose from a wide range of premium cars and drive your own way.",
    to: "/services#service-01",
    image: "/images/services/card-01.jpg",
    alt: "Illustration of self-drive car rental in Lucknow",
  },
  {
    id: "chauffeur",
    title: "Chauffeur-Driven Car Service",
    description: "Sit back, relax and enjoy a smooth, hassle-free journey with our professional chauffeurs.",
    to: "/services#service-02",
    image: "/images/services/card-02.jpg",
    alt: "Illustration of chauffeur-driven luxury car service",
  },
  {
    id: "wedding",
    title: "Wedding Car Rentals",
    description: "Make your special day even more memorable with our premium wedding cars.",
    to: "/services#service-03",
    image: "/images/services/card-03.jpg",
    alt: "Illustration of decorated wedding car rental in Lucknow",
  },
  {
    id: "airport",
    title: "Airport Transfers",
    description: "On-time pickups and drops to Lucknow Airport (LKO) with complete comfort.",
    to: "/services#service-04",
    image: "/images/services/card-04.jpg",
    alt: "Illustration of Lucknow Airport LKO car transfer",
  },
  {
    id: "outstation",
    title: "Outstation Trips",
    description: "Explore popular destinations with our well-maintained and comfortable cars.",
    to: "/services#service-06",
    image: "/images/services/card-05.jpg",
    alt: "Illustration of outstation highway road trip car",
  },
  {
    id: "corporate",
    title: "Corporate Car Rentals",
    description: "Reliable and professional mobility solutions for your business travel needs.",
    to: "/services#service-05",
    image: "/images/services/card-06.jpg",
    alt: "Illustration of corporate executive car rental",
  },
];

const AUTO_ADVANCE_MS = 3800;

export function HeroServicesWidget() {
  const shouldReduceMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [isPaused, setIsPaused] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(false);

  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  useEffect(() => {
    const onVis = () => setIsTabHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const goToCard = useCallback(
    (nextIdx: number) => {
      const normalized = (nextIdx + SERVICE_SHOWCASE_CARDS.length) % SERVICE_SHOWCASE_CARDS.length;
      if (normalized === activeIndex) return;
      setDirection(normalized > activeIndex ? 1 : -1);
      setActiveIndex(normalized);
    },
    [activeIndex]
  );

  const handleNext = useCallback(() => {
    setDirection(1);
    setActiveIndex((prev) => (prev + 1) % SERVICE_SHOWCASE_CARDS.length);
  }, []);

  const handlePrev = useCallback(() => {
    setDirection(-1);
    setActiveIndex((prev) => (prev - 1 + SERVICE_SHOWCASE_CARDS.length) % SERVICE_SHOWCASE_CARDS.length);
  }, []);

  // Auto-advance every 3.8s (pauses on hover, focus, hidden tab, or reduced motion)
  useEffect(() => {
    if (shouldReduceMotion || isPaused || isTabHidden) return;
    const timer = window.setInterval(() => {
      handleNext();
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [shouldReduceMotion, isPaused, isTabHidden, handleNext]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      handleNext();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      handlePrev();
    }
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    touchStartX.current = touch.clientX;
    touchStartY.current = touch.clientY;
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - touchStartX.current;
    const dy = touch.clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;

    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) handleNext();
      else handlePrev();
    }
  };

  const currentCard = SERVICE_SHOWCASE_CARDS[activeIndex];

  return (
    <motion.div
      aria-label="Drive Your Dreams rental services showcase"
      aria-roledescription="carousel"
      animate={{ opacity: 1, x: 0 }}
      className="hero-services-showcase"
      initial={shouldReduceMotion ? { opacity: 1, x: 0 } : { opacity: 0, x: 24 }}
      onBlur={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchEnd={handleTouchEnd}
      onTouchStart={handleTouchStart}
      tabIndex={0}
      transition={shouldReduceMotion ? { duration: 0 } : { duration: 0.65, ease: LUXURY_EASE }}
    >
      <div className="hero-services-frame">
        <AnimatePresence custom={direction} initial={false} mode="wait">
          <motion.div
            animate={{ opacity: 1, x: 0 }}
            className="hero-services-slide"
            custom={direction}
            exit={
              shouldReduceMotion
                ? { opacity: 0, transition: { duration: 0.15 } }
                : { opacity: 0, x: direction > 0 ? -24 : 24, transition: { duration: 0.3, ease: LUXURY_EASE } }
            }
            initial={
              shouldReduceMotion
                ? { opacity: 0 }
                : { opacity: 0, x: direction > 0 ? 24 : -24 }
            }
            key={currentCard.id}
            transition={{ duration: shouldReduceMotion ? 0.15 : 0.6, ease: LUXURY_EASE }}
          >
            <Link className="hero-services-card-link" to={currentCard.to}>
              <div className="hero-services-card-copy">
                <h3>{currentCard.title}</h3>
                <p>{currentCard.description}</p>
                <span aria-hidden="true" className="hero-services-underline" />
              </div>

              <div className="hero-services-card-art">
                <img
                  alt={currentCard.alt}
                  decoding="async"
                  {...({ fetchpriority: activeIndex === 0 ? "high" : "auto" } as Record<string, string>)}
                  loading={activeIndex === 0 ? "eager" : "lazy"}
                  src={currentCard.image}
                />
              </div>
            </Link>
          </motion.div>
        </AnimatePresence>
      </div>

      <div aria-label="Service showcase navigation" className="hero-services-dots" role="tablist">
        {SERVICE_SHOWCASE_CARDS.map((card, idx) => {
          const isActive = idx === activeIndex;
          return (
            <button
              aria-label={`Show ${card.title}`}
              aria-selected={isActive}
              className={`hero-services-dot${isActive ? " is-active" : ""}`}
              key={card.id}
              onClick={() => goToCard(idx)}
              role="tab"
              type="button"
            />
          );
        })}
      </div>
    </motion.div>
  );
}
