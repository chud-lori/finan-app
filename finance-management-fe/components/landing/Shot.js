const PHONE_WIDTH = 350;

/** A real app screen, saved at the exact width it is shown, so small text stays sharp. */
export default function Shot({ name, width, height, phoneHeight, alt, eager = false }) {
  const file = (size, scale) => `/landing/${name}-${size}x${scale}.webp`;
  return (
    <picture>
      {phoneHeight && (
        <source media="(max-width: 520px)" width={PHONE_WIDTH} height={phoneHeight}
          srcSet={`${file(PHONE_WIDTH, 2)} 2x, ${file(PHONE_WIDTH, 3)} 3x`} />
      )}
      {/* next/image would resize these files, and that is what blurs the text. */}
      <img src={file(width, 2)} srcSet={`${file(width, 1)} 1x, ${file(width, 2)} 2x`} width={width} height={height}
        style={{ '--shot': `${width}px` }} alt={alt} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} />
    </picture>
  );
}
