export function spriteStyle(index: number, side: number) {
  const step = 100 / (side - 1);
  return {
    backgroundSize: `${side * 100}%`,
    backgroundPosition: `${(index % side) * step}% ${Math.floor(index / side) * step}%`,
  };
}
