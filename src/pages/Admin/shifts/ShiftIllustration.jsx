import { useId } from 'react';

export default function ShiftIllustration({ night }) {
  const id = useId();
  return <svg className="sr-hospital" aria-hidden="true" viewBox="0 0 316 149" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
    <linearGradient id={id + "-face"} x1="0" y1="0" x2="0.4" y2="1"><stop stopColor="#ffffff"/><stop offset="1" stopColor="#a1cfff"/></linearGradient>
    <linearGradient id={id + "-side"} x1="0" y1="0" x2=".5" y2="1"><stop stopColor="#88c6ff"/><stop offset="1" stopColor="#407fd8"/></linearGradient>
    <linearGradient id={id + "-sun"} x2="0" y2="1"><stop stopColor={night ? "#f3faff" : "#ffd16d"}/><stop offset="1" stopColor={night ? "#b6d6ff" : "#ffe5a2"}/></linearGradient>
    </defs>
    <circle cx="209" cy="56" r="44" fill="#ffffff" opacity=".28"/><circle cx="209" cy="56" r="33" fill="#fff6ce" opacity=".52"/><circle cx="209" cy="56" r="25" fill={`url(#${id}-sun)`}/>
    <path d="M118 73Q119 68 127 68Q130 56 143 60Q148 50 158 56Q164 59 164 65Q175 63 179 73" fill="#fff" opacity=".84"/>
    <path d="M260 29Q262 25 269 25Q272 15 282 19Q294 5 303 24Q310 21 315 29Z" fill="white" opacity=".9"/>
    <path d="M89 149Q130 129 171 136L171 102H180V92H193V98H201V81H240V109L283 92V63H296V57H306V82H316V149" fill="#b9daf9" opacity=".65"/>
    <path d="M211 148V62L256 48V148" fill={`url(#${id}-face)`}/><path d="M256 48L284 62V148H256" fill={`url(#${id}-side)`}/>
    <path d="M208 62L256 47L287 61" stroke="#508fe6" strokeLinejoin="round" strokeWidth="3"/>
    <path d="M256 47V148" stroke="#669fec" strokeWidth="2"/>
    <path d="M228 64H235V71H242V78H235V85H228V78H221V71H228Z" fill="#3884df" transform="matrix(1,-.2,0,1,0,46)"/>
    {[0, 1, 2].map(i => <path key={i} d={`M218 ${94 + i * 11}l31 -6`} stroke="#72acf1" strokeWidth="6" strokeDasharray="7 3"/>)}
    {[0, 1, 2, 3, 4].map(i => <path key={i} d={`M261 ${63 + i * 12}l19 7`} stroke="#c6e7ff" strokeWidth="5" strokeDasharray="5 3"/>)}
    <path d="M180 148V104L213 95V148" fill={`url(#${id}-face)`}/><path d="M213 95L230 100V148H213" fill="#689fea"/>
    <path d="M178 104L213 94L231 100" stroke="#508fe6" strokeWidth="2"/>
    <path d="M185 113L209 107M185 124L209 118" stroke="#80b6ed" strokeWidth="5" strokeDasharray="5 3"/>
    <path d="M228 148V121L264 115L294 121V148" fill="#ecf8ff"/><path d="M264 115L294 121V148H264" fill="#9ac5ff"/>
    <path d="M225 121L264 114L295 121" stroke="#498bdb" strokeWidth="3"/>
    <path d="M236 149V129L255 126V149" fill="#4283cd"/><path d="M245 127V149" stroke="#bedefa" strokeWidth="2"/>
    <path d="M316 95C296 95 303 122 291 117C282 113 272 127 278 137Q254 137 255 150H316Z" fill="#64beb8"/>
    <path d="M316 118Q302 114 300 132Q282 126 282 142Q269 139 265 150H316" fill="#288da0"/>
    <path d="M84 150Q119 133 152 141C144 120 169 120 180 137Q191 116 201 133Q211 119 225 137L225 150" fill="#82cec7"/>
    <path d="M124 149Q163 138 176 145C187 134 199 137 205 143Q226 128 239 150" fill="#48a6aa"/>
    </svg>;
}
