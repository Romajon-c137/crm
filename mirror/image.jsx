export default function Image({
  src,
  priority,
  fill,
  unoptimized,
  quality,
  placeholder,
  blurDataURL,
  ...rest
}) {
  return (
    <img
      {...rest}
      src={src?.src ?? src}
      style={
        fill
          ? {
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              ...rest.style,
            }
          : rest.style
      }
    />
  );
}
