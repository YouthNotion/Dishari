export function phoneLinks(phone) {
  const digits = phone.replace(/\D/g, "");

  return {
    tel: `+${digits}`,
    whatsapp: digits,
  };
}
