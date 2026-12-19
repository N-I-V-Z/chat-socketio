import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/setupTests.js"],
    globals: true,
    clearMocks: true,
    restoreMocks: false,
    include: ["src/**/*.{test,spec}.{js,jsx,ts,tsx}"],
  },
});
