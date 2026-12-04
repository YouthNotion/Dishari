type DishariTheme = "light" | "dark";

interface Window {
  dishariTheme: {
    readonly STORAGE_KEY: string;
    readSavedTheme: () => DishariTheme | null;
    systemTheme: () => DishariTheme;
  };
}
