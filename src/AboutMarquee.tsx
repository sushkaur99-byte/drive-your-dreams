/**
 * AboutMarquee — Animated service image marquee for the About Us page.
 *
 * Animation: requestAnimationFrame-driven horizontal scroll (not CSS marquee).
 * Interactions: hover pause + lift, pointer drag with momentum, touch swipe.
 * Loops seamlessly by duplicating the item list.
 */

import { useEffect, useRef, useCallback } from "react";

/* ─── Data ───────────────────────────────────────────────────────────────── */

interface MarqueeItem {
  id: string;
  title: string;
  description: string;
  image: string;
  alt: string;
}

const MARQUEE_ITEMS: MarqueeItem[] = [
  {
    id: "ownership",
    title: "Hassle-Free Ownership",
    description:
      "Experience the joy of a premium car without the responsibilities of ownership — service, insurance and maintenance handled for you.",
    image: "/images/services/self-drive.jpg",
    alt: "Driver holding car keys beside a luxury sedan",
  },
  {
    id: "collection",
    title: "Premium Car Collection",
    description:
      "Choose from luxury sedans, capable SUVs and sought-after vehicles — each meticulously prepared for your journey.",
    image: "/images/services/services-hero.jpg",
    alt: "Row of premium vehicles in a showroom",
  },
  {
    id: "flexible",
    title: "Flexible Rental Plans",
    description:
      "Whether you need a car for a day, a week or a full month, our plans adapt to your schedule and budget.",
    image: "/images/services/monthly.jpg",
    alt: "Luxury car on a scenic highway representing flexible travel plans",
  },
  {
    id: "booking",
    title: "Easy Booking Experience",
    description:
      "Browse, choose and confirm your vehicle in minutes. Clear pricing, no hidden fees — just a smooth start to every trip.",
    image: "/images/services/corporate.jpg",
    alt: "Professional confirming a vehicle booking on a tablet",
  },
  {
    id: "doorstep",
    title: "Doorstep Convenience",
    description:
      "We deliver your chosen vehicle directly to your location and collect it when you're done — no detours required.",
    image: "/images/services/outstation.jpg",
    alt: "Car being delivered to a client's residence",
  },
  {
    id: "support",
    title: "Dedicated Customer Support",
    description:
      "Our team stays with you from first enquiry to final mile — responsive, knowledgeable and always on hand.",
    image: "/images/services/chauffeur.jpg",
    alt: "Professional chauffeur standing beside a premium vehicle",
  },
];

/* ─── Constants ─────────────────────────────────────────────────────────── */

const BASE_SPEED = 0.65;          // px per frame at 60fps
const MOMENTUM_DECAY = 0.93;      // friction coefficient
const MOMENTUM_THRESHOLD = 0.25;  // px/frame below which momentum stops

/* ─── Component ─────────────────────────────────────────────────────────── */

export function AboutMarquee() {
  const trackRef = useRef<HTMLDivElement>(null);

  // Animation state (all in a ref so rAF closure never goes stale)
  const stateRef = useRef({
    offset: 0,          // current translateX in px (negative = moved left)
    halfWidth: 0,       // half the total track width — the loop point
    paused: false,      // true when any item is hovered
    dragging: false,
    dragStartX: 0,
    dragLastX: 0,
    momentum: 0,        // px/frame leftover after drag release
    rafId: 0,
  });

  /* Measure the natural half-width (one copy of the list) */
  const measureHalf = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    // Track contains two identical sets; half = one set
    stateRef.current.halfWidth = track.scrollWidth / 2;
  }, []);

  /* Apply transform */
  const applyOffset = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transform = `translateX(${stateRef.current.offset}px)`;
  }, []);

  /* rAF loop */
  const tick = useCallback(() => {
    const s = stateRef.current;

    if (!s.dragging) {
      if (Math.abs(s.momentum) > MOMENTUM_THRESHOLD) {
        // Momentum phase — decelerate
        s.offset += s.momentum;
        s.momentum *= MOMENTUM_DECAY;
      } else {
        s.momentum = 0;
        // Auto-scroll phase
        if (!s.paused) {
          s.offset -= BASE_SPEED;
        }
      }
    }

    // Seamless loop: when we've scrolled one full set to the left, snap back
    if (s.halfWidth > 0 && s.offset <= -s.halfWidth) {
      s.offset += s.halfWidth;
    }
    // Guard against rightward drift past 0
    if (s.offset > 0) {
      s.offset = 0;
    }

    applyOffset();
    s.rafId = requestAnimationFrame(tick);
  }, [applyOffset]);

  /* Boot animation */
  useEffect(() => {
    measureHalf();

    const ro = new ResizeObserver(measureHalf);
    if (trackRef.current) ro.observe(trackRef.current);

    // Respect prefers-reduced-motion — freeze the marquee when active
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleMotionChange = () => {
      stateRef.current.paused = motionQuery.matches;
    };
    handleMotionChange();
    motionQuery.addEventListener("change", handleMotionChange);

    stateRef.current.rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(stateRef.current.rafId);
      ro.disconnect();
      motionQuery.removeEventListener("change", handleMotionChange);
    };
  }, [measureHalf, tick]);

  /* ── Pointer / touch drag ── */
  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    s.dragging = true;
    s.momentum = 0;
    s.dragStartX = e.clientX;
    s.dragLastX = e.clientX;
    // Capture pointer so we keep receiving events even if the cursor leaves
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (!s.dragging) return;
    const delta = e.clientX - s.dragLastX;
    s.momentum = delta;        // carry instantaneous velocity for release
    s.offset += delta;
    s.dragLastX = e.clientX;
    applyOffset();
  }, [applyOffset]);

  const onPointerUp = useCallback(() => {
    stateRef.current.dragging = false;
    // momentum is already set from last onPointerMove
  }, []);

  /* ── Hover pause ── */
  const onMouseEnter = useCallback(() => { stateRef.current.paused = true; }, []);
  const onMouseLeave = useCallback(() => { stateRef.current.paused = false; }, []);

  return (
    <section className="am-section" aria-label="Our services at a glance">
      {/* ── Header ── */}
      <div className="am-header container" data-reveal-group>
        <span className="eyebrow am-eyebrow" data-reveal>ABOUT THE EXPERIENCE</span>
        <h2 className="am-heading" data-reveal>
          More than a rental.<br />
          <em>A better way to move.</em>
        </h2>
        <p className="am-subtext" data-reveal>
          From choosing your perfect car to enjoying every journey, we make
          premium mobility effortless.
        </p>
      </div>

      {/* ── Marquee stage ── */}
      <div className="am-stage" aria-hidden="true">
        {/* Top/bottom curved masks */}
        <div className="am-mask am-mask--top" />
        <div className="am-mask am-mask--bottom" />

        {/* Left/right edge fades */}
        <div className="am-fade am-fade--left" />
        <div className="am-fade am-fade--right" />

        {/* Draggable track */}
        <div
          className="am-track"
          ref={trackRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {/* Render items twice for seamless loop */}
          {[0, 1].map((pass) =>
            MARQUEE_ITEMS.map((item) => (
              <article
                className="am-item"
                key={`${pass}-${item.id}`}
                onMouseEnter={onMouseEnter}
                onMouseLeave={onMouseLeave}
              >
                <div className="am-image-frame">
                  <img
                    alt={item.alt}
                    className="am-image"
                    draggable={false}
                    height={520}
                    loading="lazy"
                    src={item.image}
                    width={780}
                  />
                  <div className="am-image-overlay" />
                </div>
                <div className="am-caption">
                  <h3 className="am-item-title">{item.title}</h3>
                  <p className="am-item-desc">{item.description}</p>
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
