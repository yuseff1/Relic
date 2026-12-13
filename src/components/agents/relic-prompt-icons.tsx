import type { SVGProps } from 'react';

type Props = SVGProps<SVGSVGElement>;
function Icon({ children, ...props }: Props) {
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{children}</svg>;
}
export const ArrowUp = (props: Props) => <Icon {...props}><path d="M10 16V4M5.5 8.5 10 4l4.5 4.5" /></Icon>;
export const ChevronDown = (props: Props) => <Icon {...props}><path d="m5 8 5 5 5-5" /></Icon>;
export const ChevronRight = (props: Props) => <Icon {...props}><path d="m8 5 5 5-5 5" /></Icon>;
export const Plus = (props: Props) => <Icon {...props}><path d="M10 4v12M4 10h12" /></Icon>;
export const Square = (props: Props) => <Icon {...props}><rect x="5" y="5" width="10" height="10" rx="1" /></Icon>;
export const Check = (props: Props) => <Icon {...props}><path d="m4 10 4 4 8-8" /></Icon>;
export const X = (props: Props) => <Icon {...props}><path d="m5 5 10 10M15 5 5 15" /></Icon>;
export const Loader2 = (props: Props) => <Icon {...props}><path d="M10 3a7 7 0 1 1-7 7" /></Icon>;
