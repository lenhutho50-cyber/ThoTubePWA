const iphoneScreens = [
  [375, 667, 2],
  [375, 812, 3],
  [390, 844, 3],
  [393, 852, 3],
  [402, 874, 3],
  [414, 896, 2],
  [414, 896, 3],
  [428, 926, 3],
  [430, 932, 3],
  [440, 956, 3],
];

export const startupImages = iphoneScreens.map(([width, height, scale]) => ({
  path: 'icons/startup-' + width * scale + 'x' + height * scale + '.png',
  media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${scale}) and (orientation: portrait)`,
}));

export const startupLinks = startupImages.map(({ path, media }) =>
  `<link rel="apple-touch-startup-image" href="/${path}?v=2" media="${media}">`
).join('\n');
