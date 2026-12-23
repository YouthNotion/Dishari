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

export function dhakaDateInput(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value;
  const year = get("year");
  const month = get("month");
  const day = get("day");
  if (!year || !month || !day) throw new Error("The formatted date was incomplete.");
  return `${year}-${month}-${day}`;
}
