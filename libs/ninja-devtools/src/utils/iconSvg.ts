export const ICON_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <!-- Tête du ninja (capuche) -->
  <path d="M32 8
           c-12 0-19 9-19 19
           c0 3 1 6 2 8
           l1 3
           c3 3 9 6 16 6
           s13-3 16-6
           l1-3
           c1-2 2-5 2-8
           c0-10-7-19-19-19z"
        fill="#1f2937" stroke="#374151" stroke-width="1.5"/>

  <!-- Bandeau du masque -->
  <path d="M14 30
           q18-7 36 0
           l1 6
           q-19-7-38 0z"
        fill="#0b1220"/>

  <!-- Fente des yeux -->
  <path d="M20 31 h10 l-2 6 h-8z" fill="#22d3ee"/>
  <path d="M34 31 h10 l0 6 h-8z" fill="#22d3ee"/>
  <circle cx="24.5" cy="34" r="1.3" fill="#083344"/>
  <circle cx="39" cy="34" r="1.3" fill="#083344"/>

  <!-- Noeud du bandeau derrière la tête -->
  <path d="M13 32 l-9-3 3 7 -5 3 9 1z" fill="#374151"/>
  <path d="M13 32 l-9-3 3 7z" fill="#6b7280"/>

  <!-- Shuriken (accent devtool) -->
  <g transform="translate(38 42) scale(0.95)">
    <path d="M7 0 L9 5 L14 7 L9 9 L7 14 L5 9 L0 7 L5 5 Z"
          fill="#facc15" stroke="#eab308" stroke-width="0.6"/>
    <circle cx="7" cy="7" r="1.6" fill="#0b1220"/>
  </g>
</svg>
`;
