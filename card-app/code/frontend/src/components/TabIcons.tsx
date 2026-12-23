interface IconProps {
  size?: number;
  className?: string;
}

export function HomeSelect({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <g clipPath="url(#ti-home-sel)">
        <rect x="2.25" y="14.25" width="8.5" height="7.5" fill="white" stroke="white" strokeWidth="0.5"/>
        <rect x="2.25" y="2.25" width="8.5" height="9.5" fill="white" stroke="white" strokeWidth="0.5"/>
        <rect x="13.25" y="10.25" width="8.5" height="11.5" fill="white" stroke="white" strokeWidth="0.5"/>
        <rect x="13.25" y="2.25" width="8.5" height="5.5" fill="white" stroke="white" strokeWidth="0.5"/>
      </g>
      <defs>
        <clipPath id="ti-home-sel"><rect width="24" height="24" fill="white"/></clipPath>
      </defs>
    </svg>
  );
}

export function HomeDeselect({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <g clipPath="url(#ti-home-des)">
        <rect x="2.25" y="14.25" width="8.5" height="7.5" stroke="white" strokeWidth="0.5"/>
        <rect x="2.25" y="2.25" width="8.5" height="9.5" stroke="white" strokeWidth="0.5"/>
        <rect x="13.25" y="10.25" width="8.5" height="11.5" stroke="white" strokeWidth="0.5"/>
        <rect x="13.25" y="2.25" width="8.5" height="5.5" stroke="white" strokeWidth="0.5"/>
      </g>
      <defs>
        <clipPath id="ti-home-des"><rect width="24" height="24" fill="white"/></clipPath>
      </defs>
    </svg>
  );
}

export function CardSelect({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <path d="M23 17C23 18.1046 22.1046 19 21 19H3C1.89543 19 1 18.1046 1 17V10H23V17ZM21 5C22.1046 5 23 5.89543 23 7V8H1V7C1 5.89543 1.89543 5 3 5H21Z" fill="white"/>
    </svg>
  );
}

export function CardDeselect({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <path d="M3 5.25H21C21.9665 5.25 22.75 6.0335 22.75 7V17C22.75 17.9665 21.9665 18.75 21 18.75H3C2.0335 18.75 1.25 17.9665 1.25 17V7C1.25 6.0335 2.0335 5.25 3 5.25Z" stroke="white" strokeWidth="0.5"/>
      <path d="M22.75 8.25V9.75H1.25V8.25H22.75Z" fill="#FFF9F9" stroke="white" strokeWidth="0.5"/>
    </svg>
  );
}

export function InvestSelect({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <g clipPath="url(#ti-invest-sel)">
        <path d="M23.75 23.75H0.25V19.6035L6.53906 13.3134L14.873 18.2158L15.0449 18.3164L15.1816 18.1718L23.75 9.12692V23.75Z" fill="white" stroke="white" strokeWidth="0.5"/>
        <path d="M23.75 4.39648L14.4658 13.6797L6.13574 8.29004L5.95898 8.17578L5.81641 8.33008L0.25 14.3604V10.5967L5.54102 4.82422L13.8643 10.21L14.0342 10.3193L23.75 0.603516V4.39648Z" fill="white" stroke="white" strokeWidth="0.5"/>
      </g>
      <defs>
        <clipPath id="ti-invest-sel"><rect width="24" height="24" fill="white"/></clipPath>
      </defs>
    </svg>
  );
}

export function InvestDeselect({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <g clipPath="url(#ti-invest-des)">
        <path d="M23.75 23.75H0.25V19.6035L6.53906 13.3134L14.873 18.2158L15.0449 18.3164L15.1816 18.1718L23.75 9.12692V23.75Z" stroke="white" strokeWidth="0.5"/>
        <path d="M23.75 4.39648L14.4658 13.6797L6.13574 8.29004L5.95898 8.17578L5.81641 8.33008L0.25 14.3604V10.5967L5.54102 4.82422L13.8643 10.21L14.0342 10.3193L23.75 0.603516V4.39648Z" stroke="white" strokeWidth="0.5"/>
      </g>
      <defs>
        <clipPath id="ti-invest-des"><rect width="24" height="24" fill="white"/></clipPath>
      </defs>
    </svg>
  );
}

export function SettingsSelect({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <g clipPath="url(#ti-settings-sel)">
        <path d="M12 15.5C11.0717 15.5 10.1815 15.1313 9.52509 14.4749C8.86871 13.8185 8.49996 12.9283 8.49996 12C8.49996 11.0717 8.86871 10.1815 9.52509 9.52513C10.1815 8.86875 11.0717 8.5 12 8.5C12.9282 8.5 13.8185 8.86875 14.4748 9.52513C15.1312 10.1815 15.5 11.0717 15.5 12C15.5 12.9283 15.1312 13.8185 14.4748 14.4749C13.8185 15.1313 12.9282 15.5 12 15.5ZM19.43 12.97C19.47 12.65 19.5 12.33 19.5 12C19.5 11.67 19.47 11.34 19.43 11L21.54 9.37C21.73 9.22 21.78 8.95 21.66 8.73L19.66 5.27C19.54 5.05 19.27 4.96 19.05 5.05L16.56 6.05C16.04 5.66 15.5 5.32 14.87 5.07L14.5 2.42C14.4796 2.30222 14.4183 2.19543 14.3268 2.11855C14.2353 2.04168 14.1195 1.99968 14 2H9.99996C9.74996 2 9.53996 2.18 9.49996 2.42L9.12996 5.07C8.49996 5.32 7.95996 5.66 7.43996 6.05L4.94996 5.05C4.72996 4.96 4.45996 5.05 4.33996 5.27L2.33996 8.73C2.20996 8.95 2.26996 9.22 2.45996 9.37L4.56996 11C4.52996 11.34 4.49996 11.67 4.49996 12C4.49996 12.33 4.52996 12.65 4.56996 12.97L2.45996 14.63C2.26996 14.78 2.20996 15.05 2.33996 15.27L4.33996 18.73C4.45996 18.95 4.72996 19.03 4.94996 18.95L7.43996 17.94C7.95996 18.34 8.49996 18.68 9.12996 18.93L9.49996 21.58C9.53996 21.82 9.74996 22 9.99996 22H14C14.25 22 14.46 21.82 14.5 21.58L14.87 18.93C15.5 18.67 16.04 18.34 16.56 17.94L19.05 18.95C19.27 19.03 19.54 18.95 19.66 18.73L21.66 15.27C21.78 15.05 21.73 14.78 21.54 14.63L19.43 12.97Z" fill="white"/>
      </g>
      <defs>
        <clipPath id="ti-settings-sel"><rect width="24" height="24" fill="white"/></clipPath>
      </defs>
    </svg>
  );
}

export function SettingsDeselect({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <g clipPath="url(#ti-settings-des)">
        <path d="M10.0001 2.25H14.0011C14.0614 2.24995 14.12 2.27083 14.1661 2.30957C14.2102 2.34659 14.2394 2.39791 14.2511 2.4541H14.2521L14.6222 5.10449L14.6427 5.24902L14.7775 5.30273C15.3801 5.54186 15.901 5.86807 16.4103 6.25L16.5226 6.33398L16.6534 6.28223L19.1427 5.28223L19.1447 5.28125C19.248 5.23904 19.3822 5.28262 19.4406 5.38965L19.4435 5.39551L21.4435 8.85547C21.5041 8.97266 21.4725 9.10259 21.3868 9.17188L19.2775 10.8018L19.1652 10.8887L19.1818 11.0293C19.2214 11.3658 19.2501 11.6845 19.2501 12C19.2501 12.3152 19.2212 12.6241 19.1818 12.9395L19.1642 13.0791L19.2755 13.166L21.3849 14.8262C21.4721 14.895 21.5046 15.0264 21.4435 15.1445L19.4435 18.6045L19.4406 18.6104C19.3865 18.7094 19.2525 18.7576 19.1349 18.7148L16.6544 17.708L16.5216 17.6543L16.4073 17.7422C15.9019 18.131 15.3808 18.449 14.7745 18.6992L14.6417 18.7539L14.6222 18.8955L14.2531 21.5391C14.2331 21.6578 14.1283 21.7499 14.0001 21.75H10.0001C9.88782 21.75 9.7931 21.6794 9.75793 21.582L9.74622 21.5391L9.37708 18.8955L9.35754 18.751L9.2218 18.6973C8.61964 18.4583 8.09944 18.1326 7.59192 17.7422L7.47864 17.6543L7.34583 17.708L4.86438 18.7148C4.74681 18.7576 4.61379 18.7093 4.55969 18.6104L4.55676 18.6045L2.55676 15.1445L2.55481 15.1426C2.49116 15.0345 2.51985 14.9016 2.61536 14.8262L2.61438 14.8252L4.72473 13.166L4.83508 13.0791L4.81848 12.9395C4.77906 12.6241 4.75012 12.3152 4.75012 12C4.75012 11.6845 4.77889 11.3658 4.81848 11.0293L4.83508 10.8887L4.72278 10.8018L2.61536 9.17383C2.51985 9.09843 2.49115 8.96553 2.55481 8.85742L2.55676 8.85547L4.55676 5.39551L4.55969 5.38965C4.61814 5.28269 4.75232 5.239 4.85559 5.28125L4.85657 5.28223L7.3468 6.28223L7.47766 6.33398L7.58997 6.25C8.09908 5.86816 8.61939 5.54185 9.2218 5.30273L9.35754 5.24902L9.37708 5.10449L9.74622 2.46094C9.76608 2.34205 9.87185 2.25 10.0001 2.25ZM12.0001 8.25C11.0056 8.25 10.052 8.64542 9.34875 9.34863C8.64549 10.0519 8.25012 11.0054 8.25012 12C8.25012 12.9946 8.64549 13.9481 9.34875 14.6514C10.052 15.3546 11.0056 15.75 12.0001 15.75C12.9946 15.75 13.9483 15.3546 14.6515 14.6514C15.3547 13.9481 15.7501 12.9945 15.7501 12C15.7501 11.0055 15.3547 10.0519 14.6515 9.34863C13.9483 8.64541 12.9946 8.25004 12.0001 8.25Z" stroke="white" strokeWidth="0.5"/>
      </g>
      <defs>
        <clipPath id="ti-settings-des"><rect width="24" height="24" fill="white"/></clipPath>
      </defs>
    </svg>
  );
}
