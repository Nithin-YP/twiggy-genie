import Link from "next/link";

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className="brand-mark"
    >
      <rect width="32" height="32" rx="10" fill="#D3481E" />
      <path d="M7.5 21.5h17" stroke="#FFF8F0" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M9 20.5a7 7 0 0 1 14 0" stroke="#FFF8F0" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <circle cx="16" cy="10.8" r="1.9" fill="#FFF8F0" />
    </svg>
  );
}

export default function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="brand" aria-label="Twiggy Genie home">
      <LogoMark />
      <span className="brand-name">
        twiggy<span className="brand-italic">genie</span>
      </span>
    </Link>
  );
}
