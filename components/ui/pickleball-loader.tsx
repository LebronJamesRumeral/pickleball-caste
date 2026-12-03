type PickleballLoaderProps = {
  variant?: 'page' | 'section' | 'inline'
  message?: string
  className?: string
}

export function PickleballLoader({
  variant = 'section',
  message,
  className = '',
}: PickleballLoaderProps) {
  const label = message ?? 'Loading'

  return (
    <div
      className={`pickleball-loader pickleball-loader--${variant}${className ? ` ${className}` : ''}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {variant === 'inline' ? (
        <svg className="pickleball-loader__inline-ball" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
          <g className="pickleball-loader__inline-spin">
            <circle className="pickleball-loader__ball-shell" cx="16" cy="16" r="13" />
            <g className="pickleball-loader__ball-holes">
              <circle cx="11" cy="11" r="1.7" />
              <circle cx="19" cy="10" r="1.7" />
              <circle cx="23" cy="16" r="1.7" />
              <circle cx="18" cy="22" r="1.7" />
              <circle cx="10" cy="21" r="1.7" />
              <circle cx="8" cy="16" r="1.7" />
              <circle cx="15" cy="16" r="1.7" />
            </g>
          </g>
        </svg>
      ) : (
        <svg className="pickleball-loader__scene" viewBox="0 0 160 110" aria-hidden="true" focusable="false">
          <ellipse className="pickleball-loader__shadow" cx="80" cy="84" rx="26" ry="3.5" />
          <g className="pickleball-loader__trail">
            <circle className="pickleball-loader__trail-pink" cx="60" cy="47" r="5" />
            <circle className="pickleball-loader__trail-violet" cx="68" cy="47" r="3" />
            <circle className="pickleball-loader__trail-green" cx="74" cy="47" r="1.5" />
          </g>
          <g className="pickleball-loader__net">
            <path className="pickleball-loader__court-line" d="M17 96h126" />
            <path className="pickleball-loader__net-line" d="M49 78h62M51 74v9m58-9v9" />
            <path className="pickleball-loader__net-mesh" d="M57 78v5m8-5v5m8-5v5m8-5v5m8-5v5m8-5v5m8-5v5" />
          </g>
          <g className="pickleball-loader__ball">
            <circle className="pickleball-loader__ball-shell" cx="80" cy="46" r="14" />
            <g className="pickleball-loader__ball-holes">
              <circle cx="74" cy="40" r="2" />
              <circle cx="83" cy="38" r="2" />
              <circle cx="89" cy="45" r="2" />
              <circle cx="84" cy="53" r="2" />
              <circle cx="74" cy="52" r="2" />
              <circle cx="71" cy="46" r="2" />
              <circle cx="79" cy="46" r="2" />
            </g>
          </g>
        </svg>
      )}
      {message && variant !== 'inline'
        ? <span className="pickleball-loader__message">{message}</span>
        : <span className="pickleball-loader__sr-only">{label}</span>}
    </div>
  )
}
