import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { Link } from "react-router-dom";
import {
  animate,
  motion,
  useAnimationFrame,
  useMotionValue,
  useReducedMotion,
} from "motion/react";
import { ArrowIcon } from "./components";
import { calculateGstBreakdown, formatINR, GST_RATE_PERCENT, type Vehicle } from "./data";
import { LUXURY_EASE } from "./motion";

interface EditorialCarouselProps {
  vehicles: Vehicle[];
}

// 4 distinct size tiers and subtle resting tilts for the featured collection
const TIER_CONFIGS = [
  {
    tier: "large",
    aspectRatio: "16 / 10",
    restingRotation: -1.6,
    zIndex: 1,
  },
  {
    tier: "medium",
    aspectRatio: "4 / 3",
    restingRotation: 1.4,
    zIndex: 2,
  },
  {
    tier: "small",
    aspectRatio: "5 / 4",
    restingRotation: -1.2,
    zIndex: 3,
  },
  {
    tier: "medium-plus",
    aspectRatio: "16 / 10",
    restingRotation: 1.6,
    zIndex: 4,
  },
];

const GLIDE_PX_PER_SEC = 34;
const MANUAL_RESUME_GRACE_MS = 2200;
const DRAG_THRESHOLD_PX = 6;

function ChevronLeft() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

function ChevronRight() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <polygon points="5 3 19 12 5 21 5 3" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <rect x="6" y="4" width="4" height="16" rx="1" />
      <rect x="14" y="4" width="4" height="16" rx="1" />
    </svg>
  );
}

export function EditorialCarousel({ vehicles }: EditorialCarouselProps) {
  const count = vehicles.length;
  const shouldReduceMotion = useReducedMotion();

  const [currentRealIndex, setCurrentRealIndex] = useState(0);
  const [isManualPaused, setIsManualPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [controlsFocused, setControlsFocused] = useState(false);
  const [isOffScreen, setIsOffScreen] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<(HTMLElement | null)[]>([]);
  const loopWidthRef = useRef(0);
  const slideOffsetsInLoopRef = useRef<number[]>([]);
  const currentRealIndexRef = useRef(0);
  const hasInitializedXRef = useRef(false);
  const pauseUntilRef = useRef(0);
  const isAnimatingStepRef = useRef(false);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; initialX: number } | null>(null);
  const hasMovedRef = useRef(false);

  const x = useMotionValue(0);

  // Build 3 copies when count >= 2 for seamless continuous horizontal wrapping
  const slides = useMemo(() => {
    if (count < 2) {
      return vehicles.map((v, i) => ({
        vehicle: v,
        realIndex: i,
        copyIndex: 1,
        isClone: false,
        key: `single-${v.slug}`,
      }));
    }
    return [0, 1, 2].flatMap((copyIndex) =>
      vehicles.map((v, realIndex) => ({
        vehicle: v,
        realIndex,
        copyIndex,
        isClone: copyIndex !== 1,
        key: `copy-${copyIndex}-${v.slug}`,
      }))
    );
  }, [vehicles, count]);

  const wrapX = useCallback((value: number) => {
    const loopW = loopWidthRef.current;
    if (loopW <= 0) return value;
    let next = value;
    while (next <= -loopW * 2) next += loopW;
    while (next > -loopW) next -= loopW;
    return next;
  }, []);

  const syncRealIndex = useCallback(
    (trackX: number) => {
      const loopW = loopWidthRef.current;
      const offsets = slideOffsetsInLoopRef.current;
      if (loopW <= 0 || offsets.length === 0 || count === 0) return;

      const progressInLoop = ((-trackX - loopW) % loopW + loopW) % loopW;
      let nearestIdx = 0;
      let minDist = Infinity;

      for (let i = 0; i < offsets.length; i++) {
        const d = Math.abs(progressInLoop - offsets[i]);
        const wrappedDist = Math.min(d, loopW - d);
        if (wrappedDist < minDist) {
          minDist = wrappedDist;
          nearestIdx = i;
        }
      }

      if (nearestIdx !== currentRealIndexRef.current) {
        currentRealIndexRef.current = nearestIdx;
        setCurrentRealIndex(nearestIdx);
      }
    },
    [count]
  );

  const measureGeometry = useCallback(() => {
    if (count < 2) return;
    const firstCopyStart = slideRefs.current[0];
    const middleCopyStart = slideRefs.current[count];
    if (!firstCopyStart || !middleCopyStart) return;

    const loopWidth = middleCopyStart.offsetLeft - firstCopyStart.offsetLeft;
    if (loopWidth <= 0) return;

    loopWidthRef.current = loopWidth;
    const offsets: number[] = [];
    for (let i = 0; i < count; i++) {
      const slideEl = slideRefs.current[i];
      offsets.push(slideEl ? slideEl.offsetLeft - firstCopyStart.offsetLeft : i * 380);
    }
    slideOffsetsInLoopRef.current = offsets;

    if (!hasInitializedXRef.current) {
      hasInitializedXRef.current = true;
      x.set(-loopWidth);
    } else {
      x.set(wrapX(x.get()));
    }
  }, [count, wrapX, x]);

  useEffect(() => {
    measureGeometry();
    const raf = window.requestAnimationFrame(measureGeometry);
    const ro = trackRef.current ? new ResizeObserver(measureGeometry) : null;
    if (ro && trackRef.current) ro.observe(trackRef.current);
    window.addEventListener("resize", measureGeometry);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("resize", measureGeometry);
    };
  }, [measureGeometry, slides.length]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setIsOffScreen(!entries[0]?.isIntersecting);
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handleVisibility = () => {
      setIsTabHidden(document.visibilityState === "hidden");
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  // Continuous smooth luxury horizontal auto-glide
  useAnimationFrame((_time, delta) => {
    if (
      count < 2 ||
      shouldReduceMotion ||
      isManualPaused ||
      isHovered ||
      isDragging ||
      controlsFocused ||
      isOffScreen ||
      isTabHidden ||
      isAnimatingStepRef.current
    ) {
      return;
    }

    if (performance.now() < pauseUntilRef.current) {
      return;
    }

    if (loopWidthRef.current <= 0) {
      measureGeometry();
      if (loopWidthRef.current <= 0) return;
    }

    const clampedDeltaMs = Math.min(delta, 50);
    const nextX = wrapX(x.get() - (clampedDeltaMs / 1000) * GLIDE_PX_PER_SEC);
    x.set(nextX);
    syncRealIndex(nextX);
  });

  const animateToRealIndex = useCallback(
    (targetRealIndex: number) => {
      if (count < 2 || loopWidthRef.current <= 0) return;
      const offsets = slideOffsetsInLoopRef.current;
      const loopW = loopWidthRef.current;
      const normalizedIdx = ((targetRealIndex % count) + count) % count;
      const targetOffsetInLoop = offsets[normalizedIdx] ?? 0;

      // Choose the nearest visual equivalent (-targetOffset - loopW +/- loopW)
      const currentX = x.get();
      const baseTarget = -(loopW + targetOffsetInLoop);
      const candidates = [baseTarget + loopW, baseTarget, baseTarget - loopW];
      let bestTarget = baseTarget;
      let bestDist = Infinity;
      for (const candidate of candidates) {
        const dist = Math.abs(candidate - currentX);
        if (dist < bestDist) {
          bestDist = dist;
          bestTarget = candidate;
        }
      }

      pauseUntilRef.current = performance.now() + MANUAL_RESUME_GRACE_MS;
      currentRealIndexRef.current = normalizedIdx;
      setCurrentRealIndex(normalizedIdx);

      const v = vehicles[normalizedIdx];
      if (v) {
        setAnnouncement(`Showing vehicle ${normalizedIdx + 1} of ${count}: ${v.name}, ${formatINR(v.dailyPrice)} per day.`);
      }

      if (shouldReduceMotion) {
        x.set(wrapX(bestTarget));
        return;
      }

      isAnimatingStepRef.current = true;
      animate(x, bestTarget, {
        duration: 0.55,
        ease: LUXURY_EASE,
        onComplete: () => {
          isAnimatingStepRef.current = false;
          const wrapped = wrapX(x.get());
          x.set(wrapped);
          syncRealIndex(wrapped);
        },
      });
    },
    [count, shouldReduceMotion, syncRealIndex, vehicles, wrapX, x]
  );

  const handlePrev = useCallback(() => {
    animateToRealIndex(currentRealIndexRef.current - 1);
  }, [animateToRealIndex]);

  const handleNext = useCallback(() => {
    animateToRealIndex(currentRealIndexRef.current + 1);
  }, [animateToRealIndex]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "Home") {
        e.preventDefault();
        animateToRealIndex(0);
      } else if (e.key === "End") {
        e.preventDefault();
        animateToRealIndex(count - 1);
      }
    },
    [animateToRealIndex, count, handleNext, handlePrev]
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    isAnimatingStepRef.current = false;
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      initialX: x.get(),
    };
    hasMovedRef.current = false;
    setIsDragging(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.pointerX;
    const dy = e.clientY - dragStartRef.current.pointerY;

    if (!hasMovedRef.current && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
      hasMovedRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture fallback
      }
    }

    if (hasMovedRef.current) {
      const next = wrapX(dragStartRef.current.initialX + dx);
      x.set(next);
      syncRealIndex(next);
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    dragStartRef.current = null;
    setIsDragging(false);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (hasMovedRef.current) {
      pauseUntilRef.current = performance.now() + MANUAL_RESUME_GRACE_MS;
    }
  };

  const handleLinkClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (hasMovedRef.current) {
      e.preventDefault();
      e.stopPropagation();
      hasMovedRef.current = false;
    }
  };

  const handleControlsFocus = () => setControlsFocused(true);
  const handleControlsBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setControlsFocused(false);
    }
  };

  return (
    <div
      aria-label="Featured vehicles collection"
      aria-roledescription="carousel"
      className="editorial-carousel"
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      ref={containerRef}
      role="region"
    >
      <div aria-atomic="true" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {/* Carousel Viewport */}
      <div
        className={`editorial-viewport${isDragging ? " is-dragging" : ""}`}
        onPointerCancel={handlePointerUp}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <motion.div className="editorial-track" ref={trackRef} style={{ x }}>
          {slides.map((item, idx) => {
            const { vehicle, realIndex, isClone, key } = item;
            const primaryPhoto = vehicle.photos?.find((p) => p.view === "primary");
            const config = TIER_CONFIGS[realIndex % TIER_CONFIGS.length];
            const isCurrentActive = currentRealIndex === realIndex && !isClone;

            return (
              <motion.article
                aria-hidden={isClone ? true : undefined}
                aria-label={!isClone ? `${realIndex + 1} of ${count}: ${vehicle.name}` : undefined}
                aria-roledescription={!isClone ? "slide" : undefined}
                className={`editorial-slide tier-${config.tier}${isCurrentActive ? " is-active" : ""}${isClone ? " is-clone" : ""}`}
                initial={{ opacity: 0, y: 18 }}
                key={key}
                ref={(el) => {
                  slideRefs.current[idx] = el;
                }}
                role={!isClone ? "group" : undefined}
                style={{ zIndex: config.zIndex }}
                transition={{
                  duration: 0.44,
                  delay: (realIndex % count) * 0.06,
                  ease: LUXURY_EASE,
                }}
                viewport={{ once: true, amount: 0.05 }}
                whileInView={{ opacity: 1, y: 0 }}
              >
                <motion.div
                  className="editorial-slide-card"
                  transition={{ duration: 0.24, ease: LUXURY_EASE }}
                  whileHover={shouldReduceMotion ? undefined : { y: -6 }}
                >
                  <div
                    className="editorial-image-frame"
                    style={{
                      transform: shouldReduceMotion ? "none" : `rotate(${config.restingRotation}deg)`,
                      aspectRatio: config.aspectRatio,
                    }}
                  >
                    <Link
                      aria-label={`View ${vehicle.name} details`}
                      className="editorial-image-link"
                      draggable={false}
                      onClick={handleLinkClick}
                      tabIndex={isClone ? -1 : 0}
                      to={`/fleet/${vehicle.slug}`}
                    >
                      {primaryPhoto ? (
                        <img
                          alt={`${vehicle.name} exterior`}
                          className="editorial-photo"
                          decoding="async"
                          draggable={false}
                          height={primaryPhoto.height}
                          loading={realIndex < 2 ? "eager" : "lazy"}
                          src={primaryPhoto.src}
                          width={primaryPhoto.width}
                        />
                      ) : (
                        <div className="editorial-photo-fallback">
                          <span>{vehicle.name}</span>
                        </div>
                      )}
                      <div className="editorial-image-badge">
                        <span>{vehicle.category}</span>
                      </div>
                    </Link>
                  </div>

                  <div className="editorial-caption">
                    <div className="editorial-caption-header">
                      <div>
                        <span className="editorial-year">{vehicle.variant} · {vehicle.year}</span>
                        <h3 className="editorial-name">{vehicle.name}</h3>
                      </div>
                      <div className="editorial-price-stack">
                        <p className="editorial-price">
                          <strong>{formatINR(vehicle.dailyPrice)}</strong>
                          <span> / day</span>
                        </p>
                        <span className="price-gst-subline">
                          + {GST_RATE_PERCENT}% GST · {formatINR(calculateGstBreakdown(vehicle.dailyPrice).totalWithGst)} incl. GST
                        </span>
                      </div>
                    </div>

                    <div className="editorial-specs">
                      <span>{vehicle.fuel}</span>
                      <span>{vehicle.transmission}</span>
                      <span>{vehicle.seats} seats</span>
                      <span>{vehicle.kmPerDay} km / day</span>
                    </div>

                    <div className="editorial-card-footer">
                      <Link
                        aria-label={`View ${vehicle.name} specifications and booking details`}
                        className="editorial-details-link"
                        onClick={handleLinkClick}
                        tabIndex={isClone ? -1 : 0}
                        to={`/fleet/${vehicle.slug}`}
                      >
                        <span>View Details</span>
                        <ArrowIcon diagonal />
                      </Link>
                    </div>
                  </div>
                </motion.div>
              </motion.article>
            );
          })}
        </motion.div>
      </div>

      {/* Navigation Controls: Arrows, Play/Pause toggle, and Pagination Dots */}
      <div
        className="editorial-controls"
        onBlur={handleControlsBlur}
        onFocus={handleControlsFocus}
      >
        <motion.button
          aria-label="Previous vehicle"
          className="editorial-arrow-btn editorial-arrow-prev"
          onClick={handlePrev}
          type="button"
          whileHover={{ scale: 1.08 }}
          whileTap={{ scale: 0.93 }}
        >
          <ChevronLeft />
        </motion.button>

        <div aria-label="Vehicle slide selection" className="editorial-dots" role="tablist">
          {vehicles.map((v, i) => {
            const isActive = currentRealIndex === i;
            return (
              <button
                aria-label={`Show ${v.name}, ${i + 1} of ${count}`}
                aria-selected={isActive}
                className={`editorial-dot${isActive ? " is-active" : ""}`}
                key={`dot-${v.slug}`}
                onClick={() => animateToRealIndex(i)}
                role="tab"
                type="button"
              >
                <motion.span
                  animate={{ scale: isActive ? 1.15 : 1 }}
                  className="editorial-dot-pill"
                  transition={{ duration: 0.22 }}
                />
              </button>
            );
          })}
        </div>

        <motion.button
          aria-label={isManualPaused ? "Resume automatic slide glide" : "Pause automatic slide glide"}
          aria-pressed={!isManualPaused}
          className="editorial-play-pause-btn"
          onClick={() => setIsManualPaused((prev) => !prev)}
          type="button"
          whileHover={{ scale: 1.08 }}
          whileTap={{ scale: 0.93 }}
        >
          {isManualPaused ? <PlayIcon /> : <PauseIcon />}
        </motion.button>

        <motion.button
          aria-label="Next vehicle"
          className="editorial-arrow-btn editorial-arrow-next"
          onClick={handleNext}
          type="button"
          whileHover={{ scale: 1.08 }}
          whileTap={{ scale: 0.93 }}
        >
          <ChevronRight />
        </motion.button>
      </div>
    </div>
  );
}
