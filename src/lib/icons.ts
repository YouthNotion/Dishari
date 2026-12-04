export const iconNames = Object.freeze([
  "law",
  "environment",
  "people",
  "phone",
  "whatsapp",
  "mail",
  "map-pin",
  "facebook",
  "check",
  "menu",
  "close",
  "arrow-right",
  "education",
  "health",
  "linkedin",
  "sun",
  "moon",
]);

export function hasIcon(name: string) {
  return iconNames.includes(name);
}
