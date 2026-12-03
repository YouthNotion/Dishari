export function dhakaYear(date = new Date()) {
  const yearPart = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
  })
    .formatToParts(date)
    .find((part) => part.type === "year");

  if (!yearPart) {
    throw new Error("The formatted date did not include a year.");
  }

  return Number(yearPart.value);
}
