import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  animate,
  motion,
  useInView,
  useReducedMotion,
  useScroll,
  useTransform,
  type Transition,
  type Variants,
} from "motion/react";

export const LUXURY_EASE: readonly [number, number, number, number] = [0.22, 1, 0.36, 1];
export const FAST_EASE: readonly [number, number, number, number] = [0.25, 0.1, 0.25, 1];

export const SPRING_TACTILE: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export const VIEWPORT_ONCE = {
  once: true,
  amount: 0.01 as const,
};

export const TACTILE_TAP = { scale: 0.98 };

export const CARD_LIFT_HOVER = {
  y: -5,
  transition: { duration: 0.24, ease: LUXURY_EASE },
};

export const pageTransitionVariants: Variants = {
  initial: { opacity: 0.9 },
  animate: {
    opacity: 1,
    transition: { duration: 0.18, ease: FAST_EASE },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.1, ease: FAST_EASE },
  },
};

export const tabContentVariants: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.2, ease: LUXURY_EASE },
  },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: 0.12, ease: FAST_EASE },
  },
};

export const dropdownVariants: Variants = {
  initial: { opacity: 0, y: -8, scale: 0.98 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.2, ease: LUXURY_EASE },
  },
  exit: {
    opacity: 0,
    y: -6,
    scale: 0.98,
    transition: { duration: 0.14, ease: FAST_EASE },
  },
};

export const modalBackdropVariants: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.22, ease: FAST_EASE } },
  exit: { opacity: 0, transition: { duration: 0.18, ease: FAST_EASE } },
};

export const modalPanelVariants: Variants = {
  initial: { opacity: 0, y: 18, scale: 0.97 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.28, ease: LUXURY_EASE },
  },
  exit: {
    opacity: 0,
    y: 12,
    scale: 0.98,
    transition: { duration: 0.18, ease: FAST_EASE },
  },
};

export function staggerContainer(stagger = 0.08, delayChildren = 0.04): Variants {
  return {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: stagger,
        delayChildren,
      },
    },
  };
}

export function fadeUpVariant(distance = 22, duration = 0.56): Variants {
  return {
    hidden: { opacity: 0, y: distance },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration, ease: LUXURY_EASE },
    },
  };
}

export function fadeSlideXVariant(distance = -22, duration = 0.56): Variants {
  return {
    hidden: { opacity: 0, x: distance },
    visible: {
      opacity: 1,
      x: 0,
      transition: { duration, ease: LUXURY_EASE },
    },
  };
}

export function scaleRevealVariant(initialScale = 0.96, duration = 0.54): Variants {
  return {
    hidden: { opacity: 0, scale: initialScale },
    visible: {
      opacity: 1,
      scale: 1,
      transition: { duration, ease: LUXURY_EASE },
    },
  };
}

export const cinematicImageVariant: Variants = {
  hidden: { opacity: 0, scale: 1.06 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.85, ease: LUXURY_EASE },
  },
};

function getDirectionalVariant(
  direction: "up" | "left" | "right" | "none" | "scale",
  distance: number,
  duration: number
): Variants {
  switch (direction) {
    case "left":
      return fadeSlideXVariant(-Math.abs(distance), duration);
    case "right":
      return fadeSlideXVariant(Math.abs(distance), duration);
    case "scale":
      return scaleRevealVariant(0.96, duration);
    case "none":
      return {
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: { duration, ease: LUXURY_EASE } },
      };
    case "up":
    default:
      return fadeUpVariant(distance, duration);
  }
}

export function Reveal({
  children,
  direction = "up",
  delay = 0,
  distance = 22,
  duration = 0.56,
  immediate = false,
  className,
  id,
}: {
  children: ReactNode;
  direction?: "up" | "left" | "right" | "none" | "scale";
  delay?: number;
  distance?: number;
  duration?: number;
  immediate?: boolean;
  className?: string;
  id?: string;
}) {
  const baseVariants = getDirectionalVariant(direction, distance, duration);
  const variants: Variants =
    delay > 0
      ? {
          hidden: baseVariants.hidden,
          visible: {
            ...(baseVariants.visible as Record<string, unknown>),
            transition: { duration, delay, ease: LUXURY_EASE },
          },
        }
      : baseVariants;

  if (immediate) {
    return (
      <motion.div
        animate="visible"
        className={className}
        id={id}
        initial="hidden"
        variants={variants}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <motion.div
      className={className}
      id={id}
      initial="hidden"
      variants={variants}
      viewport={VIEWPORT_ONCE}
      whileInView="visible"
    >
      {children}
    </motion.div>
  );
}

export function StaggerGroup({
  children,
  className,
  stagger = 0.08,
  delayChildren = 0.04,
  immediate = false,
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
  delayChildren?: number;
  immediate?: boolean;
}) {
  const variants = staggerContainer(stagger, delayChildren);

  if (immediate) {
    return (
      <motion.div
        animate="visible"
        className={className}
        initial="hidden"
        variants={variants}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <motion.div
      className={className}
      initial="hidden"
      variants={variants}
      viewport={VIEWPORT_ONCE}
      whileInView="visible"
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className,
  direction = "up",
  distance = 20,
  duration = 0.52,
}: {
  children: ReactNode;
  className?: string;
  direction?: "up" | "left" | "right" | "scale";
  distance?: number;
  duration?: number;
}) {
  const variants = getDirectionalVariant(direction, distance, duration);
  return (
    <motion.div className={className} variants={variants}>
      {children}
    </motion.div>
  );
}

export function ParallaxBackdrop({
  containerRef,
  speed = 28,
  className = "",
  children,
}: {
  containerRef: RefObject<HTMLElement | null>;
  speed?: number;
  className?: string;
  children: ReactNode;
}) {
  const shouldReduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start end", "end start"],
  });
  const y = useTransform(scrollYProgress, [0, 1], [-speed, speed]);

  return (
    <motion.div
      className={className}
      style={shouldReduceMotion ? undefined : { y }}
    >
      {children}
    </motion.div>
  );
}

export function AnimatedCounter({
  value,
  prefix = "",
  suffix = "",
  formatIndian = false,
  duration = 0.48,
  immediate = false,
  className,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  formatIndian?: boolean;
  duration?: number;
  immediate?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const isInView = useInView(ref, { once: true, amount: 0.01 });
  const shouldReduceMotion = useReducedMotion();
  const [displayValue, setDisplayValue] = useState(() => (shouldReduceMotion ? value : 0));
  const previousValueRef = useRef(shouldReduceMotion ? value : 0);

  const shouldStart = immediate || isInView;

  useEffect(() => {
    if (shouldReduceMotion) {
      setDisplayValue(value);
      previousValueRef.current = value;
      return;
    }

    if (!shouldStart) return;

    const startValue = previousValueRef.current;
    const controls = animate(startValue, value, {
      duration: startValue === 0 ? duration : 0.35,
      ease: LUXURY_EASE,
      onUpdate(latest) {
        setDisplayValue(Math.round(latest));
      },
      onComplete() {
        previousValueRef.current = value;
        setDisplayValue(value);
      },
    });

    const safetyTimer = window.setTimeout(() => {
      previousValueRef.current = value;
      setDisplayValue(value);
    }, Math.round(duration * 1000) + 120);

    return () => {
      controls.stop();
      window.clearTimeout(safetyTimer);
    };
  }, [value, shouldStart, shouldReduceMotion, duration]);

  const formatted = formatIndian
    ? new Intl.NumberFormat("en-IN").format(displayValue)
    : String(displayValue);

  return (
    <span className={className} ref={ref}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
