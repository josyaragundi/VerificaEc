const paths = {
  menu: "M3 6h18M3 12h18M3 18h18",
  panel: "M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM9 3v18",
  lock: "M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm1 0V7a5 5 0 0 1 10 0v3m-5 4v3",
  clock: "M3 12a9 9 0 1 0 2-5.6L3 9m0-5v5h5m4-2v6l4 2",
  profile: "M12 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8ZM4 21a8 6 0 0 1 16 0",
  save: "M6 3h12v18l-6-4-6 4Z",
  more: "M4 12h.5m7.5 0h.5m7.5 0h.5",
  trash: "M3 6h18m-12 0V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  exit: "M10 4H4v16h6M9 12h12m-5-5 5 5-5 5",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 1 0 0 18Zm0-10v5m0-9v.5",
  pencil: "m15 5 4 4M4 16 17 3a2.8 2.8 0 0 1 4 4L8 20l-5 1Z",
  compare: "M3 6h15l-3-3m3 3-3 3m6 9H6l3 3m-3-3 3-3",
  leaf: "M5 18C-2 5 15 7 20 2c1 19-10 21-15 16Zm-2 4 12-12",
  send: "M12 20V4m-7 7 7-7 7 7",
  add: "M5 12h14M12 5v14",
  chat: "M20 14a4 4 0 0 1-4 4H9l-5 3V7a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4Zm-12-5h8m-8 4h5",
  plan: "M6 3h8l5 5v13H5V3h1Zm8 0v6h5M9 13h6m-6 4h4",
  people:
    "M15 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM16 4a3.5 3.5 0 0 1 0 7m2 3q4 1 4 6",
  down: "m6 9 6 6 6-6",
  close: "m6 6 12 12M6 18 18 6",
  check: "m4 12 5 5 11-11",
  copy: "M9 8h10a2 2 0 0 1 2 2v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM4 16H3V4a1 1 0 0 1 1-1h11v1",
  outward: "M7 17 18 6M7 6h11v11",
  water:
    "M2 8q2.5-3 5 0t5 0 5 0 5 0M2 13q2.5-3 5 0t5 0 5 0 5 0M2 18q2.5-3 5 0t5 0 5 0 5 0",
  work: "M4 7h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Zm4 0V4h8v3M3 12q9 4 18 0m-9 0v3",
  bus: "M6 3h12q2 0 2 2v12q0 2-2 2H6q-2 0-2-2V5q0-2 2-2Zm-2 9h16M4 6h16M7 16h1m8 0h1M7 19v2m10-2v2",
  shield: "M12 2c2 2 5 3 8 4v6q0 6-8 10-8-4-8-10V6q5-1 8-4Zm-4 10 3 3 5-6",
  quote: "M4 7h6v6q0 4-5 5m-1-5h6M14 7h6v6q0 4-5 5m-1-5h6",
  book: "M12 6q-5-3-10-1v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  retry: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
};
export type Glyph = keyof typeof paths;
export function Icon({ name, size = 17 }: { name: Glyph; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      stroke="currentColor"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Mark() {
  return (
    <svg
      aria-hidden="true"
      width="33"
      height="33"
      viewBox="0 0 36 36"
      fill="none"
    >
      <path
        fill="#0b6454"
        d="M3 11a8 8 0 0 1 8-8h14a8 8 0 0 1 8 8v12a8 8 0 0 1-8 8H13l-8 4v-7a8 8 0 0 1-2-5Z"
      />
      <path
        d="m10.5 17.5 5 5 10-11"
        stroke="#fff"
        strokeWidth="3.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="29.4"
        cy="5.9"
        r="4.3"
        stroke="#fafbf8"
        strokeWidth="1.9"
        fill="#efb651"
      />
    </svg>
  );
}
