import type { SVGProps } from 'react';

/** Metre-based badminton markings, with the 13.4 m axis running horizontally. */
export default function CourtGraphic(props: SVGProps<SVGSVGElement>) {
  return <svg viewBox="-0.7 -0.7 14.8 7.5" fill="none" aria-hidden="true" {...props}>
    <path className="court-markings" stroke="currentColor" strokeWidth=".035"
      d="M0 0h13.4v6.1H0zM0 .46h13.4M0 5.64h13.4M.76 0v6.1M12.64 0v6.1M4.72 0v6.1M8.68 0v6.1M0 3.05h4.72m3.96 0h4.72" />
    <path d="M6.7 -.1v6.3" stroke="currentColor" strokeWidth=".05" />
    <path className="court-flight" d="M2.3 4.8C4.2 .4 8.2 .6 10.6 2" stroke="currentColor" strokeWidth=".045" strokeDasharray=".12 .2" opacity=".6" />
    <circle cx="10.6" cy="2" r=".1" fill="currentColor" />
  </svg>;
}
