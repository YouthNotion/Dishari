export function phoneLinks(phone: string) {
  const digits = phone.replace(/\D/g, "");

  return {
    tel: `+${digits}`,
    whatsapp: digits,
  };
}
