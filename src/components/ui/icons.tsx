import type { SVGProps } from "react";

/** Minimal stroke icons drawn for Venus (24px grid, currentColor). */

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 18, children, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export const IconArrowRight = (props: IconProps) => <Icon {...props}><path d="M5 12h14M13 6l6 6-6 6" /></Icon>;
export const IconArrowLeft = (props: IconProps) => <Icon {...props}><path d="M19 12H5M11 18l-6-6 6-6" /></Icon>;
export const IconCheck = (props: IconProps) => <Icon {...props}><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>;
export const IconX = (props: IconProps) => <Icon {...props}><path d="M6 6l12 12M18 6L6 18" /></Icon>;
export const IconPlus = (props: IconProps) => <Icon {...props}><path d="M12 5v14M5 12h14" /></Icon>;
export const IconMenu = (props: IconProps) => <Icon {...props}><path d="M4 7h16M4 12h16M4 17h16" /></Icon>;
export const IconInfo = (props: IconProps) => <Icon {...props}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></Icon>;
export const IconAlert = (props: IconProps) => <Icon {...props}><path d="M12 4 2.8 19.5h18.4L12 4z" /><path d="M12 10v4M12 17h.01" /></Icon>;
export const IconCart = (props: IconProps) => <Icon {...props}><path d="M3 4h2l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L20.5 8H6" /><circle cx="9.5" cy="19.5" r="1.3" /><circle cx="17" cy="19.5" r="1.3" /></Icon>;
export const IconUser = (props: IconProps) => <Icon {...props}><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20c1.3-3.6 4.2-5.3 7.5-5.3s6.2 1.7 7.5 5.3" /></Icon>;
export const IconBell = (props: IconProps) => <Icon {...props}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" /></Icon>;
export const IconSearch = (props: IconProps) => <Icon {...props}><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></Icon>;
export const IconTrash = (props: IconProps) => <Icon {...props}><path d="M4.5 7h15M10 7V5h4v2M6.5 7l1 12.5h9L17.5 7" /></Icon>;
export const IconDownload = (props: IconProps) => <Icon {...props}><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" /></Icon>;
export const IconExternal = (props: IconProps) => <Icon {...props}><path d="M14 5h5v5M19 5l-8 8M18 14v5H5V6h5" /></Icon>;
export const IconVideo = (props: IconProps) => <Icon {...props}><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10.5 5-3v9l-5-3z" /></Icon>;
export const IconCalendar = (props: IconProps) => <Icon {...props}><rect x="4" y="5.5" width="16" height="14.5" rx="2" /><path d="M8 3.5v4M16 3.5v4M4 10h16" /></Icon>;
export const IconClock = (props: IconProps) => <Icon {...props}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Icon>;
export const IconHome = (props: IconProps) => <Icon {...props}><path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z" /></Icon>;
export const IconFolder = (props: IconProps) => <Icon {...props}><path d="M3.5 6.5h6l2 2h9v10.5h-17z" /></Icon>;
export const IconFile = (props: IconProps) => <Icon {...props}><path d="M6 3.5h8l4 4v13H6z" /><path d="M14 3.5v4h4M9 12h6M9 15.5h6" /></Icon>;
export const IconCard = (props: IconProps) => <Icon {...props}><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="M3 10h18M7 15h3" /></Icon>;
export const IconReceipt = (props: IconProps) => <Icon {...props}><path d="M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3z" /><path d="M9 8.5h6M9 12h6M9 15.5h3" /></Icon>;
export const IconMessage = (props: IconProps) => <Icon {...props}><path d="M4 5.5h16v10.5H9l-5 4z" /></Icon>;
export const IconSettings = (props: IconProps) => <Icon {...props}><circle cx="12" cy="12" r="3" /><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" /></Icon>;
export const IconShield = (props: IconProps) => <Icon {...props}><path d="M12 3.5 5 6.5v5.2c0 4.3 2.9 7.4 7 8.8 4.1-1.4 7-4.5 7-8.8V6.5z" /><path d="m9 12 2 2 4-4" /></Icon>;
export const IconChart = (props: IconProps) => <Icon {...props}><path d="M4 20V10M10 20V4M16 20v-7M21 20H3" /></Icon>;
export const IconUsers = (props: IconProps) => <Icon {...props}><circle cx="9" cy="9" r="3.3" /><path d="M3 19.5c.9-3 3.2-4.5 6-4.5s5.1 1.5 6 4.5" /><path d="M15.5 6a3.2 3.2 0 0 1 0 6.2M17.5 15.2c1.7.6 2.9 2 3.5 4.3" /></Icon>;
export const IconLayers = (props: IconProps) => <Icon {...props}><path d="m12 4 8.5 4.5L12 13 3.5 8.5z" /><path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5" /></Icon>;
export const IconList = (props: IconProps) => <Icon {...props}><path d="M9 6.5h11M9 12h11M9 17.5h11" /><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" /></Icon>;
export const IconBriefcase = (props: IconProps) => <Icon {...props}><rect x="3.5" y="7" width="17" height="12.5" rx="2" /><path d="M9 7V5h6v2M3.5 12h17" /></Icon>;
export const IconFilm = (props: IconProps) => <Icon {...props}><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M7.5 4.5v15M16.5 4.5v15M3.5 9h4M3.5 15h4M16.5 9h4M16.5 15h4" /></Icon>;
export const IconLogout = (props: IconProps) => <Icon {...props}><path d="M14 4.5H5v15h9M10 12h10M16.5 8.5 20 12l-3.5 3.5" /></Icon>;
export const IconPlug = (props: IconProps) => <Icon {...props}><path d="M9 3.5v4M15 3.5v4M6.5 7.5h11v3.5a5.5 5.5 0 0 1-11 0zM12 16.5v4" /></Icon>;
export const IconGrid = (props: IconProps) => <Icon {...props}><rect x="4" y="4" width="6.5" height="6.5" rx="1.2" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" /></Icon>;
export const IconRefresh = (props: IconProps) => <Icon {...props}><path d="M19.5 8.5A8 8 0 0 0 5 7.2M4.5 15.5A8 8 0 0 0 19 16.8" /><path d="M19.5 4v4.5H15M4.5 20v-4.5H9" /></Icon>;
export const IconPrinter = (props: IconProps) => <Icon {...props}><path d="M7 8.5V3.5h10v5M7 16.5H4.5v-8h15v8H17" /><rect x="7" y="13.5" width="10" height="7" /></Icon>;
