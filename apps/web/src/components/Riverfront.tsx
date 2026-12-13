/** Ilustración decorativa del río Guayas y el cerro Santa Ana. */
export function Riverfront() {
  const houses = [
    [213, 95, 36, 21],
    [244, 81, 33, 24],
    [270, 72, 27, 24],
    [293, 62, 33, 33],
    [320, 72, 26, 30],
    [341, 85, 29, 22],
    [363, 94, 36, 20],
    [204, 107, 28, 18],
    [229, 99, 40, 22],
    [263, 93, 31, 23],
    [292, 91, 36, 25],
    [325, 104, 29, 24],
    [351, 107, 28, 21],
    [379, 113, 33, 17],
    [240, 114, 30, 16],
    [272, 109, 32, 20],
    [301, 115, 29, 17],
  ];
  const colors = [
    "#e69770",
    "#f5df9e",
    "#8dc8ba",
    "#fff6dd",
    "#79b3b0",
    "#f6c675",
    "#fff3d4",
  ];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 560 170"
      className="riverfront"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient
          id="river"
          x1="0"
          y1="0"
          x2="0"
          y2="1"
          gradientUnits="objectBoundingBox"
        >
          <stop stopColor="#a7d7cd" />
          <stop offset="1" stopColor="#a7d7cd" stopOpacity="0" />
        </linearGradient>
        <pattern id="lines" width="4" height="4" patternUnits="userSpaceOnUse">
          <path
            d="M0 4 4 0"
            stroke="#1d6c62"
            strokeOpacity=".28"
            strokeWidth=".8"
          />
        </pattern>
      </defs>
      <circle cx="224" cy="68" r="44" fill="#f9d47e" />
      <path
        fill="#e1eee7"
        d="M35 130Q100 108 117 101T143 92Q158 84 184 99T225 90Q273 55 340 90Q360 101 395 87T464 104L525 130Z"
      />
      <path
        d="M153 70h51l-34 4m135-44h-47l21-3m94 26h61l-27 3M85 91h54"
        stroke="#c7ded5"
        strokeLinecap="round"
        strokeWidth="1.6"
      />
      <path
        fill="#b1d3c7"
        d="M43 131v-16h17v9h20v-19h19v13h23V79h18v43h9V95h18v36h177V95h15v12h10V76h21v33h10V94h18v35h14v-14h26v-11h18v26h23v3Z"
      />
      <g
        stroke="#456f65"
        strokeWidth="1.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path
          fill="#e5eedc"
          d="M153 130V79l12-7 8 5v53m-8-58v58m13 0V90h21v40m-96 0v-23h15v23"
        />
        <path
          d="M157 84v36m4-38v38m24-24v31m7-31v31m181-43v21m5-20v21m6-21v21"
          strokeWidth="2"
          strokeOpacity=".7"
        />
        <g transform="translate(95 96)">
          <path d="m-11 35 11-35 11 35m-19-4h16" fill="#f4e6bc" />
          <circle r="26" fill="#f9fbf5" fillOpacity=".8" />
          <circle r="23" />
          {Array.from({ length: 14 }, (_, i) => (
            <g key={i} transform={"rotate(" + (360 * i) / 14 + ")"}>
              <path d="M0 0V-25" strokeWidth=".7" />
              <circle cy="-26" r="2.5" fill="#619f94" />
            </g>
          ))}
          <circle r="3" fill="#f8b766" />
        </g>
        <path
          d="M182 130q48-39 71-49t41-29q12-7 22 2t55 29q39 14 68 47Z"
          fill="#5a9983"
        />
        <path
          d="M183 130q48-39 71-49t41-29q12-7 22 2t55 29q39 14 68 47Z"
          fill="url(#lines)"
        />
        <path d="m297 56 3-30h12l3 30Z" fill="#fff9e9" />
        <path
          d="M299 39h14l1 7h-16Zm-1-12h16v-4h-16zm3-12 5-5 6 5Z"
          fill="#317d7b"
        />
        <path d="M302 16h9v7h-9z" fill="#ffce65" />
        <path d="M306 10V6m0 10v5m-1 31v-3h3v3" />
        <path d="M325 60V36m0 0q8-4 16 1v8q-8-5-16-1" fill="#efbd55" />
        <path d="M325 41q6-3 16 1" stroke="#397f95" strokeWidth="2" />
        {houses.map(([x, y, w, h], i) => (
          <g key={i} transform={"translate(" + x + " " + y + ")"}>
            <path
              fill={colors[i % colors.length]}
              d={"M0 0h" + w + "v" + h + "H0Z"}
            />
            <path
              fill={i % 3 ? "#eb966a" : "#367366"}
              d={"M-2 0 4 -5H" + (w - 4) + "L" + (w + 2) + " 0Z"}
            />
            <path
              d={"M" + (w - 7) + " 1v" + (h - 1) + "h7V1Z"}
              stroke="none"
              fill="#225b52"
              opacity=".16"
            />
            <path d="M5 5h3v5H5zm8 0h3v5h-3z" fill="#356d64" />
            {i % 2 === 0 && <path d={"M3 13h" + (w - 7)} />}
          </g>
        ))}
        <path d="M15 132h530m-468 2h404" strokeWidth="1.5" />
        <path
          fill="#377b6d"
          d="M49 131q4-11 12-6 3-9 11-4 6-2 8 10m41 0q3-13 13-8 6-6 13 0 8-9 15 1 8-6 12 7m9 0q1-9 9-7 10-17 19-6 10-6 16 6 7-1 10 7m90 0q1-10 12-6 3-9 14-7 7-9 18 3 13-4 19 10m11 0q1-12 14-7 5-7 13-3 11-14 19 0 10-4 15 3 11-4 17 7Z"
        />
        <path d="M375 72q52 17 131-21M447 131V72m-6 0h12" />
        {[397, 474].map((x, i) => (
          <g transform={"translate(" + x + " " + (i ? 66 : 76) + ")"} key={x}>
            <path d="M0 0v6" />
            <rect x="-8" y="6" width="16" height="13" rx="4" fill="#e5a354" />
            <path fill="#e9f4ed" d="M-7 8H7v6H-7zm7 0v6" />
          </g>
        ))}
        <path
          d="M123 56q6 0 8 5 2-6 8-7m5-10q5 0 7 4 1-4 6-6m212-7q4-2 8 3 1-4 7-6"
          strokeWidth="1.6"
        />
      </g>
      <path d="m22 134 513 1-95 12-169 20-162-16Z" fill="url(#river)" />
      <g stroke="#679f93" strokeLinecap="round" strokeWidth="1.2">
        <path d="M84 139h44m16 0h38m33-1h93m12 1h28m-220 8h27m85-3h44m-22 8h31m15-6h17m98-7h41m-65 8h23m-57 7h15m-184 1h34" />
        <path
          d="m166 141 8 8h38l8-8zm13-1 4-9h21l4 9m-17-9v-8"
          stroke="#255e57"
          fill="#fff8e7"
        />
        <path d="M175 146h37" stroke="#db845e" strokeWidth="3" />
      </g>
    </svg>
  );
}
