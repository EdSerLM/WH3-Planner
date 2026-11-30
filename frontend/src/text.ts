/** Texto para buscar: sin acentos y en minúsculas ("Ejército" = "ejercito") */
export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
