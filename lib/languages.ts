export interface Language {
  code: string;
  /** Name in English, used in the prompt. */
  name: string;
  /** Name in its own script, shown on the button. */
  native: string;
  /** BCP 47 tag for the browser voice. */
  speech: string;
}

export const LANGUAGES: Language[] = [
  { code: "en", name: "English", native: "English", speech: "en-IN" },
  { code: "hi", name: "Hindi", native: "हिन्दी", speech: "hi-IN" },
  { code: "bn", name: "Bengali", native: "বাংলা", speech: "bn-IN" },
  { code: "ta", name: "Tamil", native: "தமிழ்", speech: "ta-IN" },
  { code: "te", name: "Telugu", native: "తెలుగు", speech: "te-IN" },
  { code: "mr", name: "Marathi", native: "मराठी", speech: "mr-IN" },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", speech: "gu-IN" },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ", speech: "kn-IN" },
  { code: "ml", name: "Malayalam", native: "മലയാളം", speech: "ml-IN" },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", speech: "pa-IN" },
  { code: "or", name: "Odia", native: "ଓଡ଼ିଆ", speech: "or-IN" },
  { code: "ur", name: "Urdu", native: "اردو", speech: "ur-IN" },
];

export function findLanguage(code: unknown): Language {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}
