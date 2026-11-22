import type { ReactNode, SVGProps } from "react";

export type IconName =
  | "car"
  | "pin"
  | "calendar"
  | "search"
  | "chevron"
  | "user"
  | "steering"
  | "chauffeur"
  | "rings"
  | "plane"
  | "briefcase"
  | "route"
  | "diamond"
  | "star"
  | "headset"
  | "instagram"
  | "youtube"
  | "linkedin"
  | "x"
  | "whatsapp";

const paths: Record<IconName, ReactNode> = {
  car: (
    <>
      <path d="m4 14 1.5-5a2 2 0 0 1 1.9-1.4h9.2A2 2 0 0 1 18.5 9l1.5 5v4h-2v-2H6v2H4v-4Z" />
      <path d="M5 13h14M7 17h.01M17 17h.01" />
    </>
  ),
  pin: (
    <>
      <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" />
      <circle cx="12" cy="10" r="2.2" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="16" rx="1.5" />
      <path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 13h2M14 13h2M8 17h2" />
    </>
  ),
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="m15.4 15.4 4.1 4.1" />
    </>
  ),
  chevron: <path d="m7 10 5 5 5-5" />,
  user: (
    <>
      <circle cx="12" cy="8" r="3.4" />
      <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
    </>
  ),
  steering: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M3.5 9.5c2.4 0 5.4 1 7 2.5M20.5 9.5c-2.4 0-5.4 1-7 2.5M12 14.5V21" />
    </>
  ),
  chauffeur: (
    <>
      <path d="M4 14 5.5 9a2 2 0 0 1 1.9-1.5h9.2A2 2 0 0 1 18.5 9l1.5 5v4h-2v-2H6v2H4v-4Z" />
      <path d="M5 13h14M7 17h.01M17 17h.01M9 4.5a3 3 0 0 1 6 0v1H9z" />
    </>
  ),
  rings: (
    <>
      <circle cx="9" cy="13" r="6.2" />
      <circle cx="15" cy="13" r="6.2" />
      <path d="m7.5 3 1.5-1 1.5 1-1.5 1zM13.5 3 15 2l1.5 1L15 4z" />
    </>
  ),
  plane: (
    <>
      <path d="m3 13 7 1.5 8.5 6 1.5-1-5-7 5-7-1.5-1L10 10 3 11.5z" />
      <path d="m10 10 .8-6.5 1.4-.5 2.3 7.7" />
    </>
  ),
  briefcase: (
    <>
      <rect x="3" y="7" width="18" height="13" rx="1.5" />
      <path d="M8 7V4h8v3M3 12h18M10 12v2h4v-2" />
    </>
  ),
  route: (
    <>
      <path d="M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.2" />
      <path d="M3 21h5" />
    </>
  ),
  diamond: <path d="M12 2.8 21 9l-9 12.2L3 9zM3 9h18M8.5 9 12 21l3.5-12L12 3z" />,
  star: <path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />,
  headset: (
    <>
      <path d="M4 13v-2a8 8 0 0 1 16 0v2M4 13h3v6H6a2 2 0 0 1-2-2zM20 13h-3v6h1a2 2 0 0 0 2-2zM17 20a5 5 0 0 1-5 2" />
    </>
  ),
  instagram: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <path d="M17.5 6.8h.01" />
    </>
  ),
  youtube: (
    <>
      <path d="M21 8.2a2.5 2.5 0 0 0-1.8-1.8C17.6 6 12 6 12 6s-5.6 0-7.2.4A2.5 2.5 0 0 0 3 8.2a26 26 0 0 0 0 7.6 2.5 2.5 0 0 0 1.8 1.8C6.4 18 12 18 12 18s5.6 0 7.2-.4a2.5 2.5 0 0 0 1.8-1.8 26 26 0 0 0 0-7.6Z" />
      <path d="m10 9 5 3-5 3z" />
    </>
  ),
  linkedin: (
    <>
      <path d="M5 9v10M5 5h.01M10 19v-6a4 4 0 0 1 8 0v6M10 10v9" />
    </>
  ),
  x: (
    <>
      <path d="m5 4 14 16M19 4 5 20" />
    </>
  ),
  whatsapp: (
    <path
      d="M17.5 6.5A7.8 7.8 0 0 0 6.5 17.5L5 21l3.6-1.4A7.8 7.8 0 1 0 17.5 6.5Zm-5.5 12a6.3 6.3 0 0 1-3.2-.9l-.2-.1-2.4.6.6-2.3-.2-.3a6.3 6.3 0 1 1 11.5-3.3 6.3 6.3 0 0 1-6.3 6.3Zm3.5-4.7c-.2-.1-1.1-.5-1.3-.6-.2-.1-.3-.1-.4.1-.1.2-.5.6-.6.8-.1.1-.2.2-.4.1-.2-.1-.8-.3-1.6-1a5.8 5.8 0 0 1-1.1-1.4c-.1-.2 0-.3.1-.4l.3-.3c.1-.1.1-.2.2-.3 0-.1 0-.2 0-.3 0-.1-.4-1.1-.6-1.5-.2-.4-.3-.3-.5-.3h-.4c-.1 0-.4.1-.6.3-.2.2-.7.7-.7 1.7 0 1 .8 2.1.9 2.2.1.1 1.5 2.4 3.7 3.3.5.2 1 .4 1.3.5.5.2 1 .1 1.4.1.4-.1 1.3-.5 1.5-1.1.2-.5.2-1 .1-1.1-.1-.1-.2-.2-.4-.3Z"
      fill="currentColor"
      stroke="none"
    />
  ),
};

export function WhatsAppIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="currentColor"
      viewBox="0 0 24 24"
    >
      <path d="M17.5 6.5A7.8 7.8 0 0 0 6.5 17.5L5 21l3.6-1.4A7.8 7.8 0 1 0 17.5 6.5Zm-5.5 12a6.3 6.3 0 0 1-3.2-.9l-.2-.1-2.4.6.6-2.3-.2-.3a6.3 6.3 0 1 1 11.5-3.3 6.3 6.3 0 0 1-6.3 6.3Zm3.5-4.7c-.2-.1-1.1-.5-1.3-.6-.2-.1-.3-.1-.4.1-.1.2-.5.6-.6.8-.1.1-.2.2-.4.1-.2-.1-.8-.3-1.6-1a5.8 5.8 0 0 1-1.1-1.4c-.1-.2 0-.3.1-.4l.3-.3c.1-.1.1-.2.2-.3 0-.1 0-.2 0-.3 0-.1-.4-1.1-.6-1.5-.2-.4-.3-.3-.5-.3h-.4c-.1 0-.4.1-.6.3-.2.2-.7.7-.7 1.7 0 1 .8 2.1.9 2.2.1.1 1.5 2.4 3.7 3.3.5.2 1 .4 1.3.5.5.2 1 .1 1.4.1.4-.1 1.3-.5 1.5-1.1.2-.5.2-1 .1-1.1-.1-.1-.2-.2-.4-.3Z" />
    </svg>
  );
}

export function Icon({
  name,
  ...props
}: SVGProps<SVGSVGElement> & { name: IconName }) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.65"
      viewBox="0 0 24 24"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}
