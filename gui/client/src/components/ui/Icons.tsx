export type IconName =
  | "mission"
  | "payloads"
  | "log"
  | "system"
  | "home"
  | "land"
  | "camera"
  | "record"
  | "pin"
  | "follow"
  | "sun"
  | "moon"
  | "plus"
  | "minus"
  | "close";

const PATHS: Record<IconName, string[]> = {
  mission: ["M12 3v4", "M12 17v4", "M3 12h4", "M17 12h4", "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8"],
  payloads: ["M12 3l8 4.5v9L12 21l-8-4.5v-9z", "M12 12l8-4.5", "M12 12v9", "M12 12L4 7.5"],
  log: ["M8 6h12", "M8 12h12", "M8 18h12", "M4 6h.01", "M4 12h.01", "M4 18h.01"],
  system: ["M4 6h9", "M17 6h3", "M15 4v4", "M4 12h3", "M11 12h9", "M9 10v4", "M4 18h11", "M19 18h1", "M17 16v4"],
  home: ["M3 11l9-7 9 7", "M5 10v10h14V10", "M10 20v-6h4v6"],
  land: ["M12 3v12", "M7 10l5 5 5-5", "M4 20h16"],
  camera: ["M4 8h4l2-3h4l2 3h4v11H4z", "M12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7"],
  record: ["M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12"],
  pin: ["M12 21s-6-5.5-6-10a6 6 0 1 1 12 0c0 4.5-6 10-6 10z", "M12 8.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5"],
  follow: ["M12 2v3", "M12 19v3", "M2 12h3", "M19 12h3", "M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12", "M12 10.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3"],
  sun: ["M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8", "M12 2v2", "M12 20v2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M2 12h2", "M20 12h2", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4"],
  moon: ["M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"],
  plus: ["M12 5v14", "M5 12h14"],
  minus: ["M5 12h14"],
  close: ["M6 6l12 12", "M18 6L6 18"],
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className={`icon icon-${name}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
