// Original illustration of fictional Alder Bay. Position and lighting are deterministic.
const blocks = [
  [5, 39, 24],
  [33, 28, 55],
  [51, 33, 77],
  [82, 23, 58],
  [100, 47, 39],
  [145, 44, 70],
  [183, 35, 102],
  [212, 22, 70],
  [239, 38, 118],
  [266, 34, 91],
  [294, 28, 57],
  [310, 49, 79],
  [358, 35, 97],
  [383, 45, 55],
  [434, 37, 72],
  [462, 40, 97],
  [511, 35, 105],
  [545, 32, 125],
  [574, 32, 97],
  [605, 40, 76],
  [640, 35, 64],
  [662, 26, 58],
  [697, 44, 94],
  [733, 23, 98],
  [752, 37, 74],
  [784, 28, 40],
  [845, 51, 93],
  [908, 60, 57],
]

function Tower({ x, w, h, i }: { x: number; w: number; h: number; i: number }) {
  const color = ['#403499', '#5544b3', '#6553d5', '#4139a0', '#6656cc'][i % 5]
  const side = Math.floor(w * 0.32)
  return (
    <g transform={`translate(${x} ${176 - h})`}>
      <rect x={side} width={w - side} height={h} fill={color} />
      <rect width={side} height={h} fill="#302876" />
      {i % 3 !== 0 && (
        <>
          <path d={`M3 0v-5h${w - 10}v5`} fill={color} />
          <rect x="3" y="-5" width={side} height="5" fill="#312783" />
        </>
      )}
      {i % 4 === 2 && <path d={`M${w / 2} -5v-14`} stroke="#a9abff" />}
      <path d={`M0 0h${w}`} stroke="#aea0fb" strokeWidth="1" />
      {Array.from({ length: Math.floor((h - 6) / 8) }, (_, row) =>
        Array.from({ length: Math.floor((w - side - 3) / 6) }, (_, col) => {
          const n = (row * 17 + i * 11 + col * 7 + row * col) % 13
          return (
            <rect
              key={col}
              x={side + 3 + col * 6}
              y={5 + row * 8}
              width={i % 3 === 0 ? 4 : 2.8}
              height={i % 2 === 0 ? 4 : 3}
              fill={n === 4 || n === 8 ? '#ffddaa' : n < 4 ? '#2c256f' : '#bbb0ff'}
              opacity={n === 4 || n === 8 ? 1 : n < 4 ? 0.55 : 0.35}
            />
          )
        }),
      )}
      {i % 3 === 1 && <path d={`M4 5v${h - 5}M8 5v${h - 5}`} stroke="#9485fa" opacity=".48" />}
    </g>
  )
}

function CityHall() {
  return (
    <g transform="translate(395 0)">
      <path d="M0 71V26" stroke="#cac0ff" strokeWidth="1.5" />
      <path d="M0 27q7-5 18 0v10q-7-5-18 0" fill="#ff9f87" />
      <rect x="-6" y="51" width="12" height="11" rx="1" fill="#c0a6ff" />
      <path d="M-9 52 0 45 9 52" fill="#8b76f3" />
      <path d="M-35 92a35 35 0 0 1 70 0" fill="url(#dome)" />
      {[-25, -14, 0, 14, 25].map((x) => (
        <path
          key={x}
          d={`M0 58Q${x} 62 ${x} 94`}
          stroke="#312578"
          strokeWidth="1.5"
          fill="none"
          opacity=".65"
        />
      ))}
      <rect x="-35" y="90" width="70" height="28" fill="#6150c3" />
      <path d="M-38 90h76" stroke="#b9a5ff" strokeWidth="4" />
      {[-26, -16, -6, 4, 14, 24].map((x) => (
        <rect key={x} x={x} y="94" width="4" height="10" rx="2" fill="#ffca9a" />
      ))}
      <path d="M-97 129v-10l17-14h157l20 14v10" fill="#322379" />
      <rect x="-97" y="118" width="194" height="52" fill="#5442b2" />
      <path d="M-98 119H98M-98 127H98M-98 151H98" stroke="#a496ff" strokeWidth="2" />
      {[-89, -78, -67, -56, 51, 62, 73, 84].map((x) => (
        <g key={x}>
          <rect x={x} y="132" width="5" height="12" rx="2" fill="#ffca97" />
          <rect x={x} y="155" width="5" height="9" fill="#8982fb" />
        </g>
      ))}
      <path d="M-50 167v-45L0 100l50 22v45" fill="#302571" />
      <path d="M-56 124 0 98l56 26v4H-56z" fill="#ad9bff" />
      <path d="M-44 122 0 102l44 20z" fill="#5442ac" />
      <circle cy="114" r="6" fill="#ffe0a7" />
      <path d="M0 110v4l3 1" fill="none" stroke="#4d397e" strokeWidth="1.5" strokeLinecap="round" />
      {[-44, -27, -10, 10, 27, 44].map((x) => (
        <g key={x}>
          <rect x={x - 3} y="128" width="6" height="35" fill="#bca9ff" />
          <path d={`M${x - 5} 131h10 M${x - 5} 163h10`} stroke="#e7d9ff" strokeWidth="3" />
        </g>
      ))}
      {[-35, -18, 0, 18, 35].map((x) => (
        <rect
          key={x}
          x={x - 3}
          y="139"
          width="6"
          height="24"
          rx="3"
          fill={x === 0 ? '#ffbc83' : '#7264d8'}
        />
      ))}
      <path d="M-54 166H54M-59 170H59" stroke="#af9eff" strokeWidth="3" />
    </g>
  )
}

function Pin({ x, y, fill, size = 1 }: { x: number; y: number; fill: string; size?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <circle r="28" fill={fill} opacity=".09" />
      <circle r="21" fill={fill} opacity=".17" />
      <path fill={fill} d="M-15 0a15 15 0 1 1 30 0c0 10-15 24-15 24S-15 10-15 0" />
      <circle r="6" fill="#35296e" />
    </g>
  )
}

export default function Skyline() {
  return (
    <svg className="skyline" viewBox="0 0 920 200" aria-hidden="true">
      <defs>
        <linearGradient id="dome">
          <stop stopColor="#5343bc" />
          <stop offset=".36" stopColor="#ab91ff" />
          <stop offset=".8" stopColor="#7563d8" />
          <stop offset="1" stopColor="#4b38a6" />
        </linearGradient>
        <linearGradient id="water" x2="0" y2="1">
          <stop stopColor="#5044b1" />
          <stop offset="1" stopColor="#2b236c" />
        </linearGradient>
        <linearGradient id="edge">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".2" stopColor="white" />
          <stop offset=".87" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <mask id="fade">
          <rect width="920" height="200" fill="url(#edge)" />
        </mask>
      </defs>
      <g mask="url(#fade)">
        {Array.from({ length: 57 }, (_, i) => (
          <circle
            key={i}
            cx={(i * 169) % 822}
            cy={5 + ((i * i * 23) % 107)}
            r={i % 8 === 0 ? 1.5 : 0.8}
            fill="white"
            opacity={((i % 6) + 1) / 8}
          />
        ))}
        <path
          d="M65 100h70l-8-3h-26l-7-4H74zm205-53h81l-19-4h-13l-10-4h-24zm211 30h63l-12-4h-8l-12-5h-21zm104-38h116l-17-3h-20l-13-6h-13l-21 5z"
          fill="#b5a0ff"
          opacity=".15"
        />
        <path d="M20 172 154 96l57 29 128-41 137 32 179-56 134 63 150-16v71H20" fill="#443397" />
        <g opacity=".72">
          {blocks.map(([x, w, h], i) => (
            <rect key={i} x={x - 24} y={191 - h} width={w + 12} height={h - 15} fill="#5241a8" />
          ))}
        </g>
        {blocks.map(([x, w, h], i) => (
          <Tower key={i} {...{ x, w, h, i }} />
        ))}
        <path
          d="M87 91Q131 19 231 34Q333 49 385 83 M464 67Q557 1 644 60T834 46"
          fill="none"
          stroke="#c6b3ff"
          opacity=".7"
          strokeWidth="1.25"
          strokeDasharray="3 5"
        />
        <Pin x={158} y={65} fill="#57e4d1" size={0.88} />
        <Pin x={291} y={33} fill="#b9a9ff" size={0.78} />
        <Pin x={488} y={40} fill="#ff9d82" size={1.07} />
        <Pin x={667} y={73} fill="#64e1db" size={0.82} />
        <path
          d="M0 174v-18l79-12 25 9 48-20 60 6 19-21 85 28 124 12 64-20 46-18 16 12 46-28 77 40 35-22 45 10 144-10v52"
          fill="#342680"
        />
        <CityHall />
        <path d="M53 154H304M518 148H920" stroke="#9380e2" strokeWidth="4" />
        <g fill="none" stroke="#b9a4f9" strokeWidth="1.3">
          <path d="M42 152Q113 152 171 104Q230 149 295 153M171 99v70M164 99v70" />
          <path d="M501 146Q576 143 623 99Q687 143 761 99Q815 145 914 146M623 93v76M629 93v76M761 93v76M767 93v76" />
          {Array.from({ length: 16 }, (_, i) => (
            <path key={i} d={`M${628 + i * 8.6} 147V${102 + (15 - i) * i * 0.335}`} />
          ))}
        </g>
        {Array.from({ length: 44 }, (_, i) => {
          const x = i * 19 + 56
          const h = 15 + ((i * 13) % 29)
          return x > 329 && x < 458 ? null : (
            <g key={i} transform={`translate(${x},174)`}>
              <ellipse
                cy={-h * 0.67}
                rx={h * 0.32}
                ry={h * 0.61}
                fill={['#2c226c', '#5540a1', '#1d194f', '#38357e'][i % 4]}
              />
              <path
                d={`M0 0v-${h * 0.85}m0 ${h * 0.5}-6 -8`}
                stroke="#18164e"
                fill="none"
                strokeWidth="2"
              />
            </g>
          )
        })}
        <rect y="174" width="920" height="26" fill="url(#water)" />
        <path d="M0 173h920" stroke="#221959" strokeWidth="5" />
        {Array.from({ length: 100 }, (_, i) => (
          <rect
            key={i}
            x={(i * 157) % 887}
            y={176 + ((i * i * 11) % 23)}
            width={5 + ((i * 71) % 30)}
            height="1.5"
            fill={i % 7 === 0 ? '#ffd6ac' : '#8d86fe'}
            opacity={i % 3 === 0 ? 0.5 : 0.25}
          />
        ))}
        <path
          d="M0 157q120 20 251 27l-44 2 62 10 48 5H0zM920 154l-264 30 32 2-86 14h318"
          fill="#211955"
        />
      </g>
    </svg>
  )
}
