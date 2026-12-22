import { useId } from "react";

// 提示符“>_”当眼睛和嘴的小方块。
export function Logo({ size }: { size: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" aria-hidden style={{ flex: "none" }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0B7BFF" />
          <stop offset="1" stopColor="#54C8FF" />
        </linearGradient>
      </defs>
      <path d="M13 3h18c6.600 0 11 4.400 11 11v14c0 6.600-4.400 11-11 11h-4.500L22 43l-4.500-4H13C6.400 39 2 34.600 2 28V14C2 7.400 6.400 3 13 3Z" fill={`url(#${id})`} />
      <path d="m13 14.500 6.500 6.500-6.500 6.500" fill="none" stroke="#FFFFFF" strokeWidth="3.600" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M24.500 27h7" stroke="#FFFFFF" strokeWidth="3.600" strokeLinecap="round" />
    </svg>
  );
}
