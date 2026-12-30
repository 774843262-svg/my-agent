import { useId } from "react";

/** 平时、在想、说完话的开心、犯困。 */
export type Mood = "idle" | "think" | "happy" | "sleep";

/** 站着的小鲨鱼，围一条姜黄色的围巾，名字由用户起。动作都在 buddy.css 里。 */
export function BuddyFace({ size, mood = "idle", still = false }: { size: number; mood?: Mood; still?: boolean }) {
  const id = useId();
  const url = (name: string) => `url(#${id}${name})`;
  return (
    <svg className={still ? "xiaosha xiaosha--still" : `xiaosha xiaosha--${mood}`} width={size} height={size} viewBox="0 0 240 240" aria-hidden>
      <defs>
        <linearGradient id={id + "skin"} x1="0.15" y1="0" x2="0.85" y2="1"><stop offset="0" stopColor="#7FD0FF" /><stop offset="0.45" stopColor="#4C93FF" /><stop offset="1" stopColor="#6C6BFF" /></linearGradient>
        <linearGradient id={id + "limb"} x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stopColor="#5AA6FF" /><stop offset="1" stopColor="#5A5FF2" /></linearGradient>
        <linearGradient id={id + "belly"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFFFFF" /><stop offset="1" stopColor="#DDEBFF" /></linearGradient>
        <linearGradient id={id + "scarf"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFD36B" /><stop offset="1" stopColor="#F5A02C" /></linearGradient>
        <radialGradient id={id + "shine"} cx="0.34" cy="0.2" r="0.42"><stop offset="0" stopColor="#FFFFFF" stopOpacity="0.62" /><stop offset="1" stopColor="#FFFFFF" stopOpacity="0" /></radialGradient>
        <radialGradient id={id + "eye"} cx="0.5" cy="0.8" r="0.8"><stop offset="0" stopColor="#3B62D6" /><stop offset="0.6" stopColor="#14245F" /><stop offset="1" stopColor="#0B1540" /></radialGradient>
        <clipPath id={id + "body"}><path d={BODY} /></clipPath>
      </defs>
      <ellipse className="xiaosha__shadow" cx="120" cy="231" rx="58" ry="6" fill="#1B3C8C" opacity="0.16" />
      <g className="xiaosha__all">
        <g className="xiaosha__tail"><path d="M174 190C196 194 208 184 212 164C214 152 224 146 232 150C238 154 235 163 231 170C240 172 243 181 237 187C224 198 214 212 188 214C174 214 166 200 174 190Z" fill={url("limb")} /></g>
        <path d="M100 38C102 18 118 5 141 4C149 4 151 10 147 16C141 25 143 34 151 44Z" fill={url("limb")} stroke={url("limb")} strokeWidth="4" strokeLinejoin="round" />
        <ellipse cx="92" cy="218" rx="21" ry="12" fill={url("limb")} /><ellipse cx="148" cy="218" rx="21" ry="12" fill={url("limb")} />
        <path className="xiaosha__arm" d="M52 150C28 154 10 168 5 187C3 196 11 201 19 197C32 191 46 190 56 184Z" fill={url("limb")} />
        <path className="xiaosha__arm xiaosha__arm--wave" d="M188 150C212 154 230 168 235 187C237 196 229 201 221 197C208 191 194 190 184 184Z" fill={url("limb")} />
        <path d={BODY} fill={url("skin")} />
        <g clipPath={url("body")}>
          <path d="M42 150C46 122 76 126 98 120C110 116 130 116 142 120C164 126 194 122 198 150C200 200 168 218 120 218C72 218 40 200 42 150Z" fill={url("belly")} />
          <ellipse cx="120" cy="100" rx="86" ry="84" fill={url("shine")} />
          <g stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="4.5" strokeLinecap="round" fill="none"><path d="M45 90Q50 97 47 105" /><path d="M55 84Q61 92 58 101" /><path d="M195 90Q190 97 193 105" /><path d="M185 84Q179 92 182 101" /></g>
        </g>
        <ellipse className="xiaosha__blush" cx="70" cy="135" rx="12" ry="7.5" fill="#FF8FB1" /><ellipse className="xiaosha__blush" cx="170" cy="135" rx="12" ry="7.5" fill="#FF8FB1" />
        <g className="xiaosha__eyes">
          <g><ellipse cx="87" cy="108" rx="14.5" ry="18" fill={url("eye")} /><circle cx="92" cy="100" r="5.6" fill="#FFF" /><circle cx="82" cy="115" r="2.8" fill="#FFF" opacity="0.85" /></g>
          <g><ellipse cx="153" cy="108" rx="14.5" ry="18" fill={url("eye")} /><circle cx="158" cy="100" r="5.6" fill="#FFF" /><circle cx="148" cy="115" r="2.8" fill="#FFF" opacity="0.85" /></g>
        </g>
        <g className="xiaosha__shut" fill="none" stroke="#14245F" strokeWidth="5.5" strokeLinecap="round"><path className="xiaosha__up" d="M74 112Q87 98 100 112M140 112Q153 98 166 112" /><path className="xiaosha__down" d="M74 108Q87 120 100 108M140 108Q153 120 166 108" /></g>
        <g className="xiaosha__grin"><path d="M104 133Q120 138 136 133Q135 153 120 153Q105 153 104 133Z" fill="#8E2C4E" /><path d="M112 149Q120 142 128 149Q124 153 120 153Q116 153 112 149Z" fill="#FF8FA6" /><path d="M108 134.6L112.5 141L117 136ZM123 136L127.5 141L132 134.6Z" fill="#FFF" stroke="#FFF" strokeWidth="1" strokeLinejoin="round" /></g>
        <path className="xiaosha__o" d="M113 142Q120 136 127 142Q120 149 113 142Z" fill="#8E2C4E" />
        <path d="M50 164C86 180 154 180 190 164C196 168 197 180 191 184C154 200 86 200 49 184C43 180 44 168 50 164Z" fill={url("scarf")} />
        <path className="xiaosha__knot" d="M146 182C158 180 168 184 168 192L166 214C160 218 150 217 146 212Z" fill={url("scarf")} stroke="#E8912A" strokeWidth="1.5" strokeOpacity="0.5" />
        <path d="M62 172C94 184 146 184 178 172" fill="none" stroke="#FFF" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round" />
      </g>
      <g className="xiaosha__zzz" fill="#6C8CFF" fontWeight="700" fontFamily="ui-rounded, system-ui"><text x="186" y="52" fontSize="26">z</text><text x="206" y="30" fontSize="18">z</text></g>
    </svg>
  );
}

const BODY = "M120 28C172 28 206 68 206 126C206 184 174 220 120 220C66 220 34 184 34 126C34 68 68 28 120 28Z";
